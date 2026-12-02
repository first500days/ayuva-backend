import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { FamilyService, formatAyuvaId } from './family.service';
import { FamilyAccessService } from './family-access.service';

describe('FamilyService & FamilyAccessService', () => {
  it('creates managed dependent profile with bloodGroup and formats AYUVA ID', async () => {
    const guardianId = new Types.ObjectId();
    const memberId = new Types.ObjectId();

    const userModel: any = {
      findById: jest.fn((id: string) => ({
        select: () => ({
          lean: () => ({
            exec: jest.fn().mockResolvedValue({
              _id: new Types.ObjectId(id),
              fullName: 'Shubham Singh',
              phone: '+919999999999',
              shareMedicalWallet: false,
              walletBalance: 3450,
            }),
          }),
        }),
        exec: jest.fn().mockResolvedValue({
          _id: guardianId,
          fullName: 'Shubham Singh',
          role: 'patient',
          consent: { termsAccepted: true },
          country: 'IN',
        }),
      })),
      countDocuments: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({
        id: memberId.toString(),
        _id: memberId,
        fullName: 'Ramesh Raju',
        relation: 'parent',
      }),
      find: jest.fn(() => ({
        select: () => ({
          sort: () => ({
            lean: () => ({
              exec: jest.fn().mockResolvedValue([
                { _id: memberId, fullName: 'Ramesh Raju', relation: 'parent', phone: null },
              ]),
            }),
          }),
        }),
      })),
    };

    // Wait until list() executes after add
    const profileModel: any = {
      create: jest.fn().mockResolvedValue({}),
      find: jest.fn(() => ({
        select: () => ({
          lean: () => ({
            exec: jest.fn().mockResolvedValue([
              { userId: guardianId, age: 25, gender: 'male', bloodGroup: 'B+' },
              { userId: memberId, age: 66, gender: 'male', bloodGroup: 'O+' },
            ]),
          }),
        }),
      })),
    };

    const audit: any = { record: jest.fn().mockResolvedValue(undefined) };
    const svc = new FamilyService(userModel, profileModel, audit);

    // Stub create returning consistent generated id from userModel.create
    userModel.create.mockImplementation(async (doc: any) => ({
      ...doc,
      id: doc._id.toString(),
    }));
    userModel.find.mockImplementation(() => ({
      select: () => ({
        sort: () => ({
          lean: () => ({
            exec: jest.fn().mockImplementation(async () => {
              const callArg = userModel.create.mock.calls[0]?.[0];
              return callArg
                ? [{ _id: callArg._id, fullName: callArg.fullName, relation: callArg.relation }]
                : [];
            }),
          }),
        }),
      }),
    }));

    const created = await svc.add(guardianId.toString(), {
      fullName: 'Ramesh Raju',
      relation: 'parent',
      dateOfBirth: '1958-04-12',
      gender: 'male',
      bloodGroup: 'O+',
    });

    expect(created.fullName).toBe('Ramesh Raju');
    expect(created.linkType).toBe('managed');
    expect(created.ayuvaId).toBe(formatAyuvaId(created.id));
    expect(profileModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ bloodGroup: 'O+' }),
    );
  });

  it('supports Mode 2 Adult Link request with OTP verification & in-app approval', async () => {
    const requesterId = new Types.ObjectId();
    const targetId = new Types.ObjectId();
    const linkId = new Types.ObjectId();
    let storedDoc: any = null;

    const accessModel: any = {
      findOne: jest.fn((query: any) => {
        if (query._id) {
          return { exec: jest.fn().mockResolvedValue(storedDoc) };
        }
        return { lean: () => ({ exec: jest.fn().mockResolvedValue(null) }) };
      }),
      findOneAndUpdate: jest.fn((_filter: any, update: any) => ({
        exec: jest.fn().mockImplementation(async () => {
          storedDoc = {
            _id: linkId,
            profileId: targetId,
            userId: requesterId,
            ...update.$set,
            save: jest.fn().mockImplementation(async function (this: any) {
              return this;
            }),
          };
          return storedDoc;
        }),
      })),
    };

    const userModel: any = {
      findById: jest.fn(() => ({
        select: () => ({
          lean: () => ({
            exec: jest.fn().mockResolvedValue({
              _id: requesterId,
              fullName: 'Shubham Raju',
              role: 'patient',
              status: 'active',
            }),
          }),
        }),
      })),
      findOne: jest.fn(() => ({
        exec: jest.fn().mockResolvedValue({
          _id: targetId,
          id: targetId.toString(),
          fullName: 'Lakshmi Raju',
          phone: '+919876543210',
        }),
      })),
    };

    const audit: any = { record: jest.fn().mockResolvedValue(undefined) };
    const notifications: any = { create: jest.fn().mockResolvedValue(undefined) };

    const accessSvc = new FamilyAccessService(accessModel, userModel, audit, notifications);
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      const reqRes = await accessSvc.requestAdultLink(requesterId.toString(), {
        identifier: '+919876543210',
        relation: 'parent',
        level: 'manage',
        shareWallet: true,
      });

      expect(reqRes.status).toBe('pending');
      expect(reqRes.targetName).toBe('Lakshmi Raju');
      expect(reqRes.verificationCode).toHaveLength(6);

      await expect(
        accessSvc.verifyAdultLinkOtp(requesterId.toString(), linkId.toString(), '000000'),
      ).rejects.toThrow(BadRequestException);

      const verified = await accessSvc.verifyAdultLinkOtp(
        requesterId.toString(),
        linkId.toString(),
        reqRes.verificationCode!,
      );
      expect(verified.linked).toBe(true);
      expect(verified.status).toBe('active');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
