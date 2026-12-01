import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { User } from '../../users/schemas/user.schema';

export type VaultFolderDocument = HydratedDocument<VaultFolder>;

@Schema({ timestamps: true })
export class VaultFolder {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: User.name,
    required: true,
    index: true,
  })
  patientId: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 60 })
  name: string;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'VaultFolder',
    index: true,
  })
  parentFolderId?: Types.ObjectId;

  @Prop({ trim: true, maxlength: 20 })
  color?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const VaultFolderSchema = SchemaFactory.createForClass(VaultFolder);
VaultFolderSchema.index({ patientId: 1, parentFolderId: 1, name: 1 });
