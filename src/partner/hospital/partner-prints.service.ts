import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PartnerDocumentsService } from '../documents/partner-documents.service';
import type { PartnerActor } from '../rbac/partner-perm.guard';
import {
  BillPaymentDocument,
  PartnerBillPayment,
} from './schemas/bill-payment.schema';
import { LisSample, LisSampleDocument } from './schemas/lis-sample.schema';

/** Single papers people ask for at a desk: a receipt with its refunds, a lab report. */
@Injectable()
export class PartnerPrintsService {
  constructor(
    @InjectModel(PartnerBillPayment.name)
    private readonly paymentModel: Model<BillPaymentDocument>,
    @InjectModel(LisSample.name)
    private readonly sampleModel: Model<LisSampleDocument>,
    private readonly documents: PartnerDocumentsService,
  ) {}

  async receipt(actor: PartnerActor, id: string) {
    const p = Types.ObjectId.isValid(id)
      ? await this.paymentModel
          .findOne({ _id: id, providerId: actor.provider._id })
          .exec()
      : null;
    if (!p) throw new NotFoundException('Receipt not found');
    return {
      buffer: this.documents.receiptPdf(
        p,
        actor.provider,
        await this.documents.brand(actor.provider),
      ),
      fileName: `Receipt ${p.receiptNo}.pdf`,
    };
  }

  async labReport(actor: PartnerActor, id: string) {
    const s = Types.ObjectId.isValid(id)
      ? await this.sampleModel
          .findOne({ _id: id, providerId: actor.provider._id })
          .exec()
      : null;
    if (!s) throw new NotFoundException('Sample not found');
    if (!s.verifiedAt)
      throw new BadRequestException('The result isn’t verified yet');
    return {
      buffer: this.documents.sampleReportPdf(
        s,
        actor.provider,
        await this.documents.brand(actor.provider),
      ),
      fileName: `Lab report ${s.accessionNo}.pdf`,
    };
  }
}
