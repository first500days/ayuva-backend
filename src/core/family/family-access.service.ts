import * as crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuditLogService } from '../../audit-log/audit-log.service';
import { AuditAction } from '../../audit-log/schemas/audit-log.schema';
import { AppNotificationsService } from '../../notifications/app-notifications.service';
import {
  User,
  UserDocument,
  UserRole,
  UserStatus,
} from '../users/schemas/user.schema';
import {
  FamilyAccess,
  FamilyAccessDocument,
  type FamilyAccessLevel,
} from './schemas/family-access.schema';
import type {
  RequestAdultLinkDto,
  RespondAdultLinkDto,
} from './dto/family.dto';
import { formatAyuvaId } from './family.service';

function hashOtp(otp: string): string {
  return crypto.createHash('sha256').update(otp.trim()).digest('hex');
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

@Injectable()
export class FamilyAccessService {
  constructor(
    @InjectModel(FamilyAccess.name)
    private readonly accessModel: Model<FamilyAccessDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly audit: AuditLogService,
    @Optional()
    private readonly notifications?: AppNotificationsService,
  ) {}

  private async ownedProfile(guardianId: string, profileId: string) {
    if (!Types.ObjectId.isValid(profileId))
      throw new NotFoundException('Family member not found');
    const member = await this.userModel
      .findOne({
        _id: profileId,
        managedBy: new Types.ObjectId(guardianId),
        status: UserStatus.ACTIVE,
      })
      .select('fullName')
      .lean()
      .exec();
    if (!member) throw new NotFoundException('Family member not found');
    return member;
  }

  async list(guardianId: string, profileId: string) {
    await this.ownedProfile(guardianId, profileId);
    const rows = await this.accessModel
      .find({ profileId: new Types.ObjectId(profileId) })
      .lean()
      .exec();
    const users = await this.userModel
      .find({ _id: { $in: rows.map((r) => r.userId) } })
      .select('fullName email')
      .lean()
      .exec();
    const byId = new Map(users.map((u) => [u._id.toString(), u]));
    return rows.map((r) => ({
      id: r._id.toString(),
      userId: r.userId.toString(),
      name: byId.get(r.userId.toString())?.fullName ?? 'AYUVA user',
      email: byId.get(r.userId.toString())?.email ?? null,
      level: r.level,
      status: r.status ?? 'active',
    }));
  }

  async grant(
    guardianId: string,
    profileId: string,
    email: string,
    level: FamilyAccessLevel,
  ) {
    const member = await this.ownedProfile(guardianId, profileId);
    const person = await this.userModel
      .findOne({
        email: email.trim().toLowerCase(),
        role: UserRole.PATIENT,
        status: UserStatus.ACTIVE,
      })
      .select('fullName managedBy')
      .lean()
      .exec();
    if (!person || person.managedBy)
      throw new BadRequestException(
        'No AYUVA account uses that email. Ask them to sign up first.',
      );
    if (person._id.toString() === guardianId)
      throw new BadRequestException('You already manage this profile');
    await this.accessModel
      .updateOne(
        { profileId: member._id, userId: person._id },
        {
          $set: {
            level,
            status: 'active',
            linkType: 'shared_dependent',
            grantedBy: new Types.ObjectId(guardianId),
          },
        },
        { upsert: true },
      )
      .exec();
    await this.audit.record({
      actorId: guardianId,
      action: AuditAction.FAMILY_PERMISSIONS_UPDATE,
      targetType: 'User',
      targetId: member._id.toString(),
      metadata: { granteeId: person._id.toString(), level, change: 'granted' },
    });
    return (await this.list(guardianId, profileId)).find(
      (r) => r.userId === person._id.toString(),
    )!;
  }

  /**
   * Mode 2: Request linking an independent adult's AYUVA account by phone, email, or AYUVA ID.
   * Requires approval via in-app notification OR the 6-digit verification OTP.
   */
  async requestAdultLink(requesterId: string, dto: RequestAdultLinkDto) {
    const requester = await this.userModel
      .findById(requesterId)
      .select('fullName managedBy role status')
      .lean()
      .exec();
    if (!requester || requester.role !== UserRole.PATIENT || requester.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Active patient account required');
    }
    if (requester.managedBy) {
      throw new BadRequestException('Managed profiles cannot send account link requests');
    }

    const target = await this.findAdultByIdentifier(dto.identifier);
    if (!target) {
      throw new NotFoundException(
        'No active AYUVA adult account matched that Phone number, Email, or AYUVA ID.',
      );
    }
    if (target._id.toString() === requesterId) {
      throw new BadRequestException('You cannot link your own account as a family member');
    }

    const existing = await this.accessModel
      .findOne({
        profileId: target._id,
        userId: new Types.ObjectId(requesterId),
      })
      .lean()
      .exec();

    if (existing && (existing.status === 'active' || existing.status === undefined)) {
      throw new BadRequestException(`${target.fullName} is already linked to your family switcher`);
    }

    const otp = generateSixDigitOtp();
    const otpExpiresAt = new Date(Date.now() + 15 * 60_000);

    const doc = await this.accessModel
      .findOneAndUpdate(
        {
          profileId: target._id,
          userId: new Types.ObjectId(requesterId),
        },
        {
          $set: {
            level: dto.level,
            status: 'pending',
            linkType: 'linked_adult',
            relation: dto.relation,
            shareWallet: !!dto.shareWallet,
            otpHash: hashOtp(otp),
            otpExpiresAt,
            grantedBy: target._id,
          },
        },
        { upsert: true, new: true },
      )
      .exec();

    try {
      await this.notifications?.create(target._id.toString(), {
        trigger: 'family_link_request',
        category: 'family',
        title: 'Family Account Link Request',
        message: `${requester.fullName} requested ${dto.level === 'manage' ? 'full caregiver' : 'view-only'} access as ${dto.relation}. Approval OTP: ${otp}`,
        lockScreenText: 'New AYUVA family link request',
        actionLabel: 'Review Request',
        actionRoute: '/(tabs)/profile',
      });
    } catch {
      // Notification failure should never block link creation.
    }

    await this.audit.record({
      actorId: requesterId,
      action: AuditAction.FAMILY_PERMISSIONS_UPDATE,
      targetType: 'User',
      targetId: target._id.toString(),
      metadata: { linkId: doc._id.toString(), relation: dto.relation, change: 'requested_adult_link' },
    });

    return {
      linkId: doc._id.toString(),
      targetName: target.fullName,
      targetAyuvaId: formatAyuvaId(target._id.toString()),
      relation: dto.relation,
      level: dto.level,
      shareWallet: !!dto.shareWallet,
      status: 'pending' as const,
      expiresAt: otpExpiresAt.toISOString(),
      // Included in non-production / when SMS gateway is not configured so testers can complete verification end-to-end.
      ...(process.env.NODE_ENV !== 'production' ? { verificationCode: otp } : {}),
    };
  }

  /** Complete Mode 2 link by entering the 6-digit OTP shared by the linked adult. */
  async verifyAdultLinkOtp(requesterId: string, linkId: string, otp: string) {
    if (!Types.ObjectId.isValid(linkId)) {
      throw new NotFoundException('Link request not found');
    }
    const doc = await this.accessModel
      .findOne({
        _id: new Types.ObjectId(linkId),
        userId: new Types.ObjectId(requesterId),
      })
      .exec();
    if (!doc) throw new NotFoundException('Link request not found');
    if (doc.status === 'active') return { linked: true, status: 'active' };
    if (!doc.otpHash || !doc.otpExpiresAt || doc.otpExpiresAt < new Date()) {
      throw new BadRequestException('Verification OTP expired. Request a new link.');
    }
    if (doc.otpHash !== hashOtp(otp)) {
      throw new BadRequestException('Invalid OTP code. Please check with your family member.');
    }

    doc.status = 'active';
    doc.otpHash = undefined;
    doc.otpExpiresAt = undefined;
    await doc.save();

    await this.audit.record({
      actorId: requesterId,
      action: AuditAction.FAMILY_PERMISSIONS_UPDATE,
      targetType: 'User',
      targetId: doc.profileId.toString(),
      metadata: { linkId: doc._id.toString(), change: 'verified_adult_otp' },
    });

    return { linked: true, status: 'active', profileId: doc.profileId.toString() };
  }

  /** Returns incoming (for approval by this adult) and outgoing (sent by this user) pending adult links. */
  async listPendingLinks(userId: string) {
    const uid = new Types.ObjectId(userId);
    const [incoming, outgoing] = await Promise.all([
      this.accessModel.find({ profileId: uid, status: 'pending' }).sort({ updatedAt: -1 }).lean().exec(),
      this.accessModel.find({ userId: uid, status: 'pending' }).sort({ updatedAt: -1 }).lean().exec(),
    ]);

    const relatedIds = [
      ...incoming.map((r) => r.userId),
      ...outgoing.map((r) => r.profileId),
    ];
    const users = await this.userModel
      .find({ _id: { $in: relatedIds } })
      .select('fullName phone email')
      .lean()
      .exec();
    const byId = new Map(users.map((u) => [u._id.toString(), u]));

    return {
      incoming: incoming.map((r) => {
        const from = byId.get(r.userId.toString());
        return {
          id: r._id.toString(),
          requesterId: r.userId.toString(),
          requesterName: from?.fullName ?? 'AYUVA Member',
          requesterPhone: from?.phone ?? null,
          relation: r.relation ?? 'family',
          level: r.level,
          shareWallet: r.shareWallet ?? false,
          createdAt: (r as any).createdAt ?? null,
        };
      }),
      outgoing: outgoing.map((r) => {
        const target = byId.get(r.profileId.toString());
        return {
          id: r._id.toString(),
          targetId: r.profileId.toString(),
          targetName: target?.fullName ?? 'AYUVA Member',
          targetAyuvaId: formatAyuvaId(r.profileId.toString()),
          relation: r.relation ?? 'family',
          level: r.level,
          shareWallet: r.shareWallet ?? false,
          expiresAt: r.otpExpiresAt ?? null,
        };
      }),
    };
  }

  /** Target adult approves or declines an incoming link request in-app. */
  async respondToAdultLink(targetUserId: string, linkId: string, dto: RespondAdultLinkDto) {
    if (!Types.ObjectId.isValid(linkId)) {
      throw new NotFoundException('Link request not found');
    }
    const doc = await this.accessModel
      .findOne({
        _id: new Types.ObjectId(linkId),
        profileId: new Types.ObjectId(targetUserId),
      })
      .exec();
    if (!doc) throw new NotFoundException('Link request not found');

    doc.status = dto.action === 'approve' ? 'active' : 'declined';
    if (dto.level) doc.level = dto.level;
    if (dto.shareWallet !== undefined) doc.shareWallet = dto.shareWallet;
    doc.otpHash = undefined;
    doc.otpExpiresAt = undefined;
    await doc.save();

    await this.audit.record({
      actorId: targetUserId,
      action: AuditAction.FAMILY_PERMISSIONS_UPDATE,
      targetType: 'User',
      targetId: doc.userId.toString(),
      metadata: { linkId: doc._id.toString(), action: dto.action },
    });

    return { id: doc._id.toString(), status: doc.status, level: doc.level };
  }

  /** Allows either side of an active adult link to unlink cleanly. */
  async unlinkAdult(actorId: string, profileId: string) {
    if (!Types.ObjectId.isValid(profileId)) {
      throw new NotFoundException('Linked profile not found');
    }
    const res = await this.accessModel
      .deleteOne({
        $or: [
          { profileId: new Types.ObjectId(profileId), userId: new Types.ObjectId(actorId) },
          { profileId: new Types.ObjectId(actorId), userId: new Types.ObjectId(profileId) },
        ],
      })
      .exec();
    if (!res.deletedCount) throw new NotFoundException('Linked profile not found');
    await this.audit.record({
      actorId,
      action: AuditAction.FAMILY_LINK_REVOKE,
      targetType: 'User',
      targetId: profileId,
      metadata: { change: 'unlinked' },
    });
    return { unlinked: true };
  }

  async setLevel(
    guardianId: string,
    profileId: string,
    accessId: string,
    level: FamilyAccessLevel,
  ) {
    await this.ownedProfile(guardianId, profileId);
    const res = await this.accessModel
      .updateOne(
        { _id: accessId, profileId: new Types.ObjectId(profileId) },
        { $set: { level } },
      )
      .exec();
    if (!res.matchedCount) throw new NotFoundException('Access not found');
    await this.audit.record({
      actorId: guardianId,
      action: AuditAction.FAMILY_PERMISSIONS_UPDATE,
      targetType: 'User',
      targetId: profileId,
      metadata: { accessId, level, change: 'level' },
    });
    return { id: accessId, level };
  }

  async revoke(guardianId: string, profileId: string, accessId: string) {
    await this.ownedProfile(guardianId, profileId);
    const res = await this.accessModel
      .deleteOne({ _id: accessId, profileId: new Types.ObjectId(profileId) })
      .exec();
    if (!res.deletedCount) throw new NotFoundException('Access not found');
    await this.audit.record({
      actorId: guardianId,
      action: AuditAction.FAMILY_PERMISSIONS_UPDATE,
      targetType: 'User',
      targetId: profileId,
      metadata: { accessId, change: 'revoked' },
    });
    return { removed: true };
  }

  /** Active profiles another account gave this user access to (shared dependents or linked adults). */
  async sharedWith(userId: string) {
    const rows = await this.accessModel
      .find({
        userId: new Types.ObjectId(userId),
        $or: [{ status: 'active' }, { status: { $exists: false } }],
      })
      .lean()
      .exec();
    if (!rows.length) return [];
    const members = await this.userModel
      .find({
        _id: { $in: rows.map((r) => r.profileId) },
        status: UserStatus.ACTIVE,
      })
      .select('fullName relation phone')
      .lean()
      .exec();
    const byId = new Map(members.map((m) => [m._id.toString(), m]));
    return rows.flatMap((r) => {
      const m = byId.get(r.profileId.toString());
      return m
        ? [
            {
              id: m._id.toString(),
              fullName: m.fullName,
              relation: r.relation ?? m.relation ?? 'other',
              level: r.level,
              linkType: r.linkType ?? 'shared_dependent',
              shareWallet: r.shareWallet ?? false,
              phone: m.phone ?? null,
            },
          ]
        : [];
    });
  }

  private async findAdultByIdentifier(raw: string): Promise<UserDocument | null> {
    const trimmed = raw.trim();
    const baseFilter = {
      role: UserRole.PATIENT,
      status: UserStatus.ACTIVE,
      $or: [{ managedBy: { $exists: false } }, { managedBy: null }],
    };

    if (trimmed.includes('@')) {
      return this.userModel
        .findOne({ ...baseFilter, email: trimmed.toLowerCase() })
        .exec();
    }

    // Extract digits for phone number or AYV · 5961 · 2026 token matching
    const ayvMatch = trimmed.match(/AYV\s*[·\-\s]*([A-Z0-9]{4})/i);
    if (ayvMatch) {
      const code = ayvMatch[1].toUpperCase();
      const candidates = await this.userModel.find(baseFilter).select('fullName phone').exec();
      return (
        candidates.find((c) => {
          const digits = c.id.replace(/\D/g, '').slice(-4) || c.id.slice(-4).toUpperCase();
          return digits.toUpperCase() === code;
        }) ?? null
      );
    }

    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length >= 6) {
      const last10 = digitsOnly.slice(-10);
      const exact = await this.userModel
        .findOne({
          ...baseFilter,
          phone: { $in: [trimmed, digitsOnly, `+${digitsOnly}`, `+91${last10}`, last10] },
        })
        .exec();
      if (exact) return exact;

      const bySuffix = await this.userModel
        .findOne({
          ...baseFilter,
          phone: { $regex: `${last10}$` },
        })
        .exec();
      if (bySuffix) return bySuffix;
    }

    if (digitsOnly.length === 4 || /^[a-z0-9]{4}$/i.test(trimmed)) {
      const code = trimmed.toUpperCase();
      const candidates = await this.userModel.find(baseFilter).select('fullName phone').exec();
      return (
        candidates.find((c) => {
          const shortId = c.id.replace(/\D/g, '').slice(-4) || c.id.slice(-4).toUpperCase();
          return shortId.toUpperCase() === code;
        }) ?? null
      );
    }

    return null;
  }
}
