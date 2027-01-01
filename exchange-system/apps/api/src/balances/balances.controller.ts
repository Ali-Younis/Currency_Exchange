import { Controller, Get, Post, Put, Body, Query, UseGuards } from '@nestjs/common';
import { BalancesService } from './balances.service';
import { SetOpeningBalanceDto } from './dto/set-balance.dto';
import { SetSafeDto } from './dto/set-safe.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthTokenPayload } from '@exchange/shared';

@Controller('balances')
@UseGuards(JwtAuthGuard)
export class BalancesController {
  constructor(private readonly svc: BalancesService) {}

  // ── The Safe ──
  @Get('safe')
  getSafe() {
    return this.svc.getSafe();
  }

  @Put('safe')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  setSafe(@Body() dto: SetSafeDto, @CurrentUser() user: AuthTokenPayload) {
    return this.svc.setSafe(dto, user.sub);
  }

  @Get('safe/log')
  getSafeLog(
    @Query('currencyId') currencyId?: string,
    @Query('type') type?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.svc.getSafeLog({
      currencyId,
      type,
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
    });
  }

  // ── Compatibility / legacy ──
  @Get()
  getByDate(@Query('date') date: string) {
    const sessionDate = date ?? new Date().toISOString().split('T')[0];
    return this.svc.getByDate(sessionDate);
  }

  @Get('current')
  getCurrentBalances(@Query('date') date?: string) {
    return this.svc.getCurrentBalances(date);
  }

  @Get('history')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getHistory() {
    return this.svc.getHistory();
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  upsert(@Body() dto: SetOpeningBalanceDto, @CurrentUser() user: AuthTokenPayload) {
    return this.svc.upsert(dto, user.sub);
  }
}
