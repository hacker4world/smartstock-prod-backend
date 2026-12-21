import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Account } from './entities/account.entity';
import { PasswordResetRequest } from './entities/password-reset-request.entity';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ListPasswordResetRequestsDto } from './dto/list-password-reset-requests.dto';
import {
  SuccessResponse,
  successResponse,
} from '../common/utils/success-response';

const REQUEST_COOLDOWN_MS = 30 * 60 * 1000;
const REQUEST_VALIDITY_MS = 15 * 60 * 1000;

@Injectable()
export class PasswordResetService {
  constructor(
    @InjectRepository(PasswordResetRequest)
    private readonly passwordResetRequestRepository: Repository<PasswordResetRequest>,
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
    private readonly configService: ConfigService,
  ) {}

  async createRequest(
    dto: ForgotPasswordDto,
  ): Promise<SuccessResponse<PasswordResetRequest>> {
    const username = dto.username.trim();

    const account = await this.accountRepository.findOne({
      where: { username },
    });

    if (!account) {
      throw new NotFoundException(
        `Aucun compte avec le nom d'utilisateur "${username}" n'a été trouvé`,
      );
    }

    const now = new Date();
    const latestRequest = await this.passwordResetRequestRepository.findOne({
      where: { account: { id: account.id } },
      order: { createdAt: 'DESC' },
    });

    if (latestRequest) {
      const elapsed =
        now.getTime() - new Date(latestRequest.createdAt).getTime();
      if (elapsed < REQUEST_COOLDOWN_MS) {
        const remainingMinutes = Math.ceil(
          (REQUEST_COOLDOWN_MS - elapsed) / (60 * 1000),
        );
        throw new HttpException(
          `Vous avez déjà effectué une demande de réinitialisation. Veuillez réessayer dans ${remainingMinutes} minute${remainingMinutes > 1 ? 's' : ''}.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const savedRequest = await this.passwordResetRequestRepository.manager.transaction(
      async (manager) => {
        const requestRepository =
          manager.getRepository(PasswordResetRequest);

        // Filing a new request discards all previous ones for this account.
        await requestRepository
          .createQueryBuilder()
          .delete()
          .from(PasswordResetRequest)
          .where('accountId = :accountId', { accountId: account.id })
          .execute();

        const newRequest = requestRepository.create({
          account,
          valid: true,
          createdAt: now,
        });
        return requestRepository.save(newRequest);
      },
    );

    return successResponse(
      savedRequest,
      'Votre demande de réinitialisation a été envoyée avec succès',
    );
  }

  async changePassword(
    dto: ChangePasswordDto,
  ): Promise<SuccessResponse<null>> {
    const request = await this.passwordResetRequestRepository.findOne({
      where: { id: dto.requestId },
      relations: ['account'],
    });

    if (!request) {
      throw new NotFoundException(
        `Demande de réinitialisation avec l'ID ${dto.requestId} introuvable`,
      );
    }

    if (!request.valid) {
      // Invalidated requests are never kept in history.
      await this.passwordResetRequestRepository.delete(request.id);
      throw new BadRequestException(
        "Cette demande de réinitialisation n'est plus valide",
      );
    }

    const expiresAt = new Date(request.createdAt).getTime() + REQUEST_VALIDITY_MS;
    if (Date.now() > expiresAt) {
      // Expired requests are discarded as soon as their invalidity is detected.
      await this.passwordResetRequestRepository.delete(request.id);
      throw new BadRequestException(
        'Cette demande de réinitialisation a expiré',
      );
    }

    if (!request.account) {
      throw new NotFoundException(
        `Le compte associé à la demande ${dto.requestId} est introuvable`,
      );
    }

    if (!dto.newPassword || dto.newPassword.length < 8) {
      throw new BadRequestException(
        'Le mot de passe doit contenir au moins 8 caractères',
      );
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

    await this.accountRepository.manager.transaction(async (manager) => {
      const accountRepository = manager.getRepository(Account);
      const requestRepository = manager.getRepository(PasswordResetRequest);

      await accountRepository.update(
        { id: request.account.id },
        { password: hashedPassword },
      );

      // A completed reset discards every request belonging to this account.
      await requestRepository
        .createQueryBuilder()
        .delete()
        .from(PasswordResetRequest)
        .where('accountId = :accountId', { accountId: request.account.id })
        .execute();
    });

    return successResponse(null, 'Mot de passe modifié avec succès');
  }

  async findAll(dto: ListPasswordResetRequestsDto): Promise<
    SuccessResponse<{
      items: PasswordResetRequest[];
      total: number;
      page: number;
      pageSize: number;
      lastPage: boolean;
    }>
  > {
    const maxPageSize = this.configService.get<number>('PAGE_SIZE', 20);
    const page = dto.page ?? 1;
    const requestedPageSize = dto.pageSize ?? maxPageSize;
    const pageSize = Math.min(requestedPageSize, maxPageSize);

    const query = this.passwordResetRequestRepository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.account', 'account')
      .orderBy('request.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    if (dto.username?.trim()) {
      query.andWhere('UPPER(account.username) LIKE UPPER(:username)', {
        username: `%${dto.username.trim()}%`,
      });
    }

    const [items, total] = await query.getManyAndCount();

    return successResponse(
      {
        items,
        total,
        page,
        pageSize,
        lastPage: page * pageSize >= total,
      },
      'Demandes de réinitialisation récupérées avec succès',
    );
  }

  async deny(id: number): Promise<SuccessResponse<PasswordResetRequest>> {
    const request = await this.passwordResetRequestRepository.findOne({
      where: { id },
      relations: ['account'],
    });

    if (!request) {
      throw new NotFoundException(
        `Demande de réinitialisation avec l'ID ${id} introuvable`,
      );
    }

    await this.passwordResetRequestRepository.delete(request.id);

    return successResponse(request, 'Demande de réinitialisation refusée');
  }
}
