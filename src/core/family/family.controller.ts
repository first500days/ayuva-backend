import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { ConsentGuard } from '../../auth/guards/consent.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../../auth/interfaces/jwt-payload.interface';
import { FamilyService } from './family.service';
import {
  CreateFamilyMemberDto,
  GrantFamilyAccessDto,
  RequestAdultLinkDto,
  RespondAdultLinkDto,
  UpdateFamilyAccessDto,
  UpdateFamilyMemberDto,
  UpdateFamilyWalletDto,
  VerifyAdultLinkOtpDto,
} from './dto/family.dto';
import { FamilyAccessService } from './family-access.service';

/**
 * The signed-in person's family profiles, adult link requests, and wallet sharing.
 * Always about the account holder: the profile switch (X-Ayuva-Profile) never applies here.
 */
@ApiTags('Family profiles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, ConsentGuard)
@Controller('family')
export class FamilyController {
  constructor(
    private readonly family: FamilyService,
    private readonly access: FamilyAccessService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Self, managed dependents, and linked adult accounts' })
  list(@CurrentUser() user: JwtPayload) {
    return this.family.list(user.sub);
  }

  @Get('wallet')
  @ApiOperation({ summary: 'Get ring-fenced Medical Wallet balance and family-sharing status' })
  getWallet(@CurrentUser() user: JwtPayload) {
    return this.family.getWalletSummary(user.sub);
  }

  @Patch('wallet')
  @ApiOperation({ summary: 'Toggle Share Medical Wallet or add funds' })
  updateWallet(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateFamilyWalletDto,
  ) {
    return this.family.updateWalletSummary(user.sub, dto);
  }

  @Get('links/pending')
  @ApiOperation({ summary: 'List incoming and outgoing pending adult account link requests' })
  pendingLinks(@CurrentUser() user: JwtPayload) {
    return this.access.listPendingLinks(user.sub);
  }

  @Post('link-adult')
  @ApiOperation({ summary: 'Request to link an existing adult AYUVA account by Phone, Email, or AYUVA ID' })
  requestAdultLink(
    @CurrentUser() user: JwtPayload,
    @Body() dto: RequestAdultLinkDto,
  ) {
    return this.access.requestAdultLink(user.sub, dto);
  }

  @Post('link-adult/verify-otp')
  @ApiOperation({ summary: 'Verify the 6-digit OTP to activate a Linked Adult account' })
  verifyAdultOtp(
    @CurrentUser() user: JwtPayload,
    @Body() dto: VerifyAdultLinkOtpDto,
  ) {
    return this.access.verifyAdultLinkOtp(user.sub, dto.linkId, dto.otp);
  }

  @Post('links/:id/respond')
  @ApiOperation({ summary: 'Approve or decline an incoming adult link request in-app' })
  respondAdultLink(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RespondAdultLinkDto,
  ) {
    return this.access.respondToAdultLink(user.sub, id, dto);
  }

  @Delete('links/:profileId')
  @ApiOperation({ summary: 'Unlink an active adult account link' })
  unlinkAdult(
    @CurrentUser() user: JwtPayload,
    @Param('profileId') profileId: string,
  ) {
    return this.access.unlinkAdult(user.sub, profileId);
  }

  @Post()
  @ApiOperation({
    summary:
      'Add a managed dependent family member (own records and appointments; no separate login)',
  })
  add(@CurrentUser() user: JwtPayload, @Body() dto: CreateFamilyMemberDto) {
    return this.family.add(user.sub, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateFamilyMemberDto,
  ) {
    return this.family.update(user.sub, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.family.remove(user.sub, id);
  }

  @Get(':id/access')
  @ApiOperation({
    summary:
      'Other accounts with access to this family profile, and their level',
  })
  accessList(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.access.list(user.sub, id);
  }

  @Post(':id/access')
  @ApiOperation({
    summary:
      "Give another AYUVA account access to this family profile: 'view' (read only) or 'manage' (book, cancel, upload, share)",
  })
  grant(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: GrantFamilyAccessDto,
  ) {
    return this.access.grant(user.sub, id, dto.email, dto.level);
  }

  @Patch(':id/access/:accessId')
  setLevel(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('accessId') accessId: string,
    @Body() dto: UpdateFamilyAccessDto,
  ) {
    return this.access.setLevel(user.sub, id, accessId, dto.level);
  }

  @Delete(':id/access/:accessId')
  revoke(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('accessId') accessId: string,
  ) {
    return this.access.revoke(user.sub, id, accessId);
  }
}
