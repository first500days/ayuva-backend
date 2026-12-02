import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** What a second adult may do with a profile: read only, or act for it. */
export type FamilyAccessLevel = 'view' | 'manage';
export type FamilyAccessStatus = 'pending' | 'active' | 'declined';
export type FamilyLinkType = 'shared_dependent' | 'linked_adult';

/**
 * Shared access between AYUVA accounts:
 * - 'shared_dependent': another guardian granted access to a managed dependent profile.
 * - 'linked_adult': an independent adult account linked via phone/email/AYUVA ID + OTP or in-app approval.
 */
@Schema({ timestamps: true, collection: 'family_access' })
export class FamilyAccess {
  /** The target patient profile being viewed/managed. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  profileId: Types.ObjectId;

  /** The caregiver/member account granted access to switch to `profileId`. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: ['view', 'manage'], required: true })
  level: FamilyAccessLevel;

  @Prop({
    type: String,
    enum: ['pending', 'active', 'declined'],
    default: 'active',
    index: true,
  })
  status?: FamilyAccessStatus;

  @Prop({
    type: String,
    enum: ['shared_dependent', 'linked_adult'],
    default: 'shared_dependent',
  })
  linkType?: FamilyLinkType;

  @Prop()
  relation?: string;

  @Prop({ default: false })
  shareWallet?: boolean;

  @Prop()
  otpHash?: string;

  @Prop()
  otpExpiresAt?: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  grantedBy: Types.ObjectId;
}

export type FamilyAccessDocument = HydratedDocument<FamilyAccess>;
export const FamilyAccessSchema = SchemaFactory.createForClass(FamilyAccess);
FamilyAccessSchema.index({ profileId: 1, userId: 1 }, { unique: true });
