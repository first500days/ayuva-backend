import { FamilyAccessService } from './family-access.service';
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
import { patientAge } from '../../common/utils/age.util';
import {
  HealthProfile,
  HealthProfileDocument,
} from '../health-profile/schemas/health-profile.schema';
import {
  User,
  UserDocument,
  UserRole,
  UserStatus,
} from '../users/schemas/user.schema';
import {
  CreateFamilyMemberDto,
  UpdateFamilyMemberDto,
  UpdateFamilyWalletDto,
} from './dto/family.dto';

export const MAX_FAMILY_MEMBERS = 8;

export function formatAyuvaId(userId: string): string {
  const digits = userId.replace(/\D/g, '').slice(-4) || userId.slice(-4).toUpperCase();
  return `AYV · ${digits} · ${new Date().getFullYear()}`;
}

@Injectable()
export class FamilyService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(HealthProfile.name)
    private readonly profileModel: Model<HealthProfileDocument>,
    private readonly audit: AuditLogService,
    @Optional() private readonly access?: FamilyAccessService,
  ) {}

  async list(userId: string) {
    const [me, members, sharedEntries] = await Promise.all([
      this.userModel
        .findById(userId)
        .select('fullName phone shareMedicalWallet walletBalance')
        .lean()
        .exec(),
      this.userModel
        .find({
          managedBy: new Types.ObjectId(userId),
          status: UserStatus.ACTIVE,
        })
        .select('fullName relation phone')
        .sort({ createdAt: 1 })
        .lean()
        .exec(),
      this.access?.sharedWith(userId) ?? Promise.resolve([]),
    ]);
    if (!me) throw new NotFoundException('Account not found');

    const allIds = [
      new Types.ObjectId(userId),
      ...members.map((m) => m._id),
      ...sharedEntries
        .filter((s) => Types.ObjectId.isValid(s.id))
        .map((s) => new Types.ObjectId(s.id)),
    ];

    const profiles = await this.profileModel
      .find({ userId: { $in: allIds } })
      .select('userId age dateOfBirth gender bloodGroup')
      .lean()
      .exec();
    const byUser = new Map(profiles.map((p) => [p.userId.toString(), p]));
    const selfProfile = byUser.get(userId);

    return [
      {
        id: userId,
        fullName: me.fullName,
        relation: 'self',
        self: true,
        linkType: 'primary' as const,
        ayuvaId: formatAyuvaId(userId),
        phone: me.phone ?? null,
        age: selfProfile ? (patientAge(selfProfile).age ?? null) : null,
        gender: selfProfile?.gender ?? null,
        bloodGroup: selfProfile?.bloodGroup || null,
        shareWallet: me.shareMedicalWallet ?? false,
      },
      ...members.map((m) => {
        const idStr = m._id.toString();
        const p = byUser.get(idStr);
        return {
          id: idStr,
          fullName: m.fullName,
          relation: m.relation ?? 'other',
          self: false,
          linkType: 'managed' as const,
          ayuvaId: formatAyuvaId(idStr),
          phone: m.phone ?? null,
          age: p ? (patientAge(p).age ?? null) : null,
          gender: p?.gender ?? null,
          bloodGroup: p?.bloodGroup || null,
          shareWallet: me.shareMedicalWallet ?? false,
        };
      }),
      ...sharedEntries.map((m) => {
        const p = byUser.get(m.id);
        return {
          id: m.id,
          fullName: m.fullName,
          relation: m.relation,
          self: false,
          linkType: (m.linkType === 'linked_adult' ? 'linked_adult' : 'managed') as
            | 'linked_adult'
            | 'managed',
          ayuvaId: formatAyuvaId(m.id),
          phone: m.phone ?? null,
          age: p ? (patientAge(p).age ?? null) : null,
          gender: p?.gender ?? null,
          bloodGroup: p?.bloodGroup || null,
          sharedLevel: m.level,
          shareWallet: m.shareWallet ?? false,
        };
      }),
    ];
  }

  async getWalletSummary(userId: string) {
    const me = await this.userModel
      .findById(userId)
      .select('walletBalance shareMedicalWallet managedBy')
      .lean()
      .exec();
    if (!me) throw new NotFoundException('Account not found');
    const balance = typeof me.walletBalance === 'number' ? me.walletBalance : 3450;
    const shareMedicalWallet = me.shareMedicalWallet ?? false;
    return {
      balance,
      shareMedicalWallet,
      currency: 'INR',
    };
  }

  async updateWalletSummary(userId: string, dto: UpdateFamilyWalletDto) {
    const me = await this.userModel.findById(userId).exec();
    if (!me) throw new NotFoundException('Account not found');
    if (dto.shareMedicalWallet !== undefined) {
      me.shareMedicalWallet = dto.shareMedicalWallet;
    }
    if (typeof dto.addFunds === 'number' && dto.addFunds > 0) {
      const current = typeof me.walletBalance === 'number' ? me.walletBalance : 3450;
      me.walletBalance = current + Math.round(dto.addFunds);
    }
    await me.save();
    return {
      balance: typeof me.walletBalance === 'number' ? me.walletBalance : 3450,
      shareMedicalWallet: me.shareMedicalWallet ?? false,
      currency: 'INR',
    };
  }

  async add(userId: string, dto: CreateFamilyMemberDto) {
    const guardian = await this.userModel.findById(userId).exec();
    if (!guardian || guardian.role !== UserRole.PATIENT)
      throw new BadRequestException(
        'Only patient accounts can add family members',
      );
    if (guardian.managedBy)
      throw new BadRequestException('A family member can’t add family members');
    const count = await this.userModel.countDocuments({
      managedBy: guardian._id,
      status: UserStatus.ACTIVE,
    });
    if (count >= MAX_FAMILY_MEMBERS)
      throw new BadRequestException(
        `Up to ${MAX_FAMILY_MEMBERS} family members`,
      );
    const dob = new Date(dto.dateOfBirth);
    if (Number.isNaN(dob.getTime()) || dob > new Date())
      throw new BadRequestException('Enter a valid date of birth');
    const id = new Types.ObjectId();
    const member = await this.userModel.create({
      _id: id,
      fullName: dto.fullName.trim(),
      email: `family-${id.toString()}@dependents.ayuva.invalid`,
      role: UserRole.PATIENT,
      status: UserStatus.ACTIVE,
      consent: guardian.consent,
      country: guardian.country,
      timezone: guardian.timezone,
      language: guardian.language,
      managedBy: guardian._id,
      relation: dto.relation,
    });
    await this.profileModel.create({
      userId: member._id,
      dateOfBirth: dob,
      age: patientAge({ dateOfBirth: dob }).age ?? 0,
      gender: dto.gender,
      ...(dto.bloodGroup ? { bloodGroup: dto.bloodGroup } : {}),
    });
    await this.record(
      userId,
      member,
      `Family member added: ${member.fullName} (${dto.relation})`,
    );
    return (await this.list(userId)).find((p) => p.id === member.id)!;
  }

  async update(userId: string, id: string, dto: UpdateFamilyMemberDto) {
    const member = await this.member(userId, id);
    if (dto.fullName !== undefined) member.fullName = dto.fullName.trim();
    if (dto.relation !== undefined) member.relation = dto.relation;
    await member.save();
    if (dto.bloodGroup !== undefined) {
      await this.profileModel
        .updateOne({ userId: member._id }, { $set: { bloodGroup: dto.bloodGroup } })
        .exec();
    }
    await this.record(
      userId,
      member,
      `Family member updated: ${member.fullName}`,
    );
    return (await this.list(userId)).find((p) => p.id === member.id)!;
  }

  /** Takes the profile off the switcher. Their records stay, as medical records must. */
  async remove(userId: string, id: string) {
    const member = await this.member(userId, id);
    member.status = UserStatus.DEACTIVATED;
    member.deactivatedAt = new Date();
    await member.save();
    await this.record(
      userId,
      member,
      `Family member removed: ${member.fullName}`,
    );
    return { removed: true };
  }

  private async member(userId: string, id: string) {
    if (!Types.ObjectId.isValid(id))
      throw new NotFoundException('Family member not found');
    const m = await this.userModel
      .findOne({
        _id: id,
        managedBy: new Types.ObjectId(userId),
        status: UserStatus.ACTIVE,
      })
      .exec();
    if (!m) throw new NotFoundException('Family member not found');
    return m;
  }

  private record(userId: string, member: UserDocument, label: string) {
    return this.audit.record({
      actorId: userId,
      action: AuditAction.FAMILY_PROFILE_UPDATE,
      targetType: 'User',
      targetId: member.id,
      metadata: { label },
    });
  }
}
