import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MedicalRecordType } from '../../core/records/schemas/medical-record.schema';
import { AppNotificationsService } from '../../notifications/app-notifications.service';
import { PartnerDocumentsService } from '../documents/partner-documents.service';
import type { PartnerActor } from '../rbac/partner-perm.guard';
import { tubesFor } from '../hospital/lis-tests';
import { PartnerLisService } from '../hospital/partner-lis.service';
import { PartnerVisitsService } from '../visits/partner-visits.service';
import { PartnerDeskService } from './partner-desk.service';
import { AfterRxDto, CertificateDto } from './dto/after-rx.dto';
import {
  Prescription,
  PrescriptionDocument,
  PrescriptionStatus,
} from './schemas/prescription.schema';

/** What a doctor can send with a signed prescription: tests to book, the next visit, a certificate. */
@Injectable()
export class PartnerAfterRxService {
  constructor(
    @InjectModel(Prescription.name)
    private readonly rxModel: Model<PrescriptionDocument>,
    private readonly visits: PartnerVisitsService,
    private readonly desk: PartnerDeskService,
    private readonly documents: PartnerDocumentsService,
    private readonly notifications: AppNotificationsService,
    private readonly lis: PartnerLisService,
  ) {}

  async send(actor: PartnerActor, id: string, dto: AfterRxDto) {
    const rx = await this.load(actor, id);
    const done: string[] = [];
    const problems: string[] = [];
    const attempt = async (what: () => Promise<string>) => {
      try {
        done.push(await what());
      } catch (err) {
        problems.push(err instanceof Error ? err.message : 'Not sent');
      }
    };
    if (dto.tests && rx.investigations.length)
      await attempt(async () => {
        // The hospital's own lab already has the ones it can run.
        const waiting = await this.lis.waitingTests(actor, rx.patientId);
        const toBook = rx.investigations.filter((t) => {
          const tests = tubesFor([t]).flatMap((x) => x.tests);
          return !tests.length || tests.some((x) => !waiting.has(x));
        });
        if (!toBook.length) return 'The hospital lab already has these tests';
        await this.notifications.create(rx.patientId.toString(), {
          trigger: 'tests_advised',
          category: 'appointments',
          title: 'Tests to book',
          message: `${rx.doctorName} advised: ${toBook.join(', ')}.`,
          lockScreenText: 'Your doctor sent you something',
          actionLabel: 'Book tests',
          actionRoute: '/tests',
        });
        return 'Tests sent to the patient to book';
      });
    if (dto.followUp && rx.followUpDate)
      await attempt(async () => {
        const a = await this.visits.reserveReview(
          actor,
          rx.patientId.toString(),
          rx.followUpDate!.toISOString().slice(0, 10),
        );
        return `Follow-up booked for ${a.date} at ${a.time}`;
      });
    if (dto.certificate)
      await attempt(async () => {
        const { buffer, fileName } = await this.certificate(
          actor,
          id,
          dto.certificate!,
        );
        await this.documents.deliverToVault({
          patientId: rx.patientId,
          buffer,
          fileName,
          type: MedicalRecordType.CERTIFICATE,
          providerName: actor.provider.name,
          attendingPhysician: rx.doctorName,
          notification: {
            trigger: 'certificate_available',
            title: 'Medical certificate',
            message: `${rx.doctorName} sent you a medical certificate.`,
            lockScreenText: 'A new document is in your vault',
          },
        });
        return 'Certificate sent to the patient';
      });
    return { done, problems };
  }

  async certificate(actor: PartnerActor, id: string, dto: CertificateDto) {
    const rx = await this.load(actor, id);
    const desk = await this.desk.details(actor.provider._id, rx.patientId);
    const from = new Date(`${dto.from}T00:00:00.000Z`);
    if (Number.isNaN(from.getTime()))
      throw new BadRequestException('Choose the first day');
    const buffer = this.documents.certificatePdf(
      rx,
      {
        kind: dto.kind,
        from,
        to: new Date(from.getTime() + ((dto.days ?? 1) - 1) * 864e5),
        days: dto.days ?? 1,
        age: desk.age,
      },
      actor.provider,
      await this.documents.brand(actor.provider, rx.signatureRef),
    );
    return {
      buffer,
      fileName: `${dto.kind === 'fitness' ? 'Fitness' : 'Medical'} certificate ${rx.patientName}.pdf`,
    };
  }

  /** Only the doctor who signed it may send more in their name. */
  private async load(actor: PartnerActor, id: string) {
    const rx = Types.ObjectId.isValid(id)
      ? await this.rxModel
          .findOne({
            _id: id,
            providerId: actor.provider._id,
            authorUserId: new Types.ObjectId(actor.userId),
            status: PrescriptionStatus.SIGNED,
          })
          .exec()
      : null;
    if (!rx) throw new NotFoundException('Signed prescription not found');
    return rx;
  }
}
