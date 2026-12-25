import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Account } from '../../accounts-module/entities/account.entity';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import {
  successResponse,
  SuccessResponse,
} from '../utils/success-response';
import { AiConversationService } from './ai-conversation.service';
import { AiService, ChatResult } from './ai.service';
import type {
  ConversationDetail,
  ConversationSummary,
} from './conversation.types';
import { ChatDto } from './dto/chat.dto';
import { CreateConversationDto } from './dto/create-conversation.dto';

interface AuthenticatedRequest extends Request {
  user: Account;
}

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly conversations: AiConversationService,
  ) {}

  @Get('conversations')
  async listConversations(
    @Req() request: AuthenticatedRequest,
  ): Promise<SuccessResponse<ConversationSummary[]>> {
    const conversations = await this.conversations.listConversations(
      request.user.id,
    );
    return successResponse(conversations);
  }

  @Get('conversations/:id')
  async getConversation(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<ConversationDetail>> {
    const conversation = await this.conversations.getConversation(
      request.user.id,
      id,
    );
    return successResponse(conversation);
  }

  @Post('conversations')
  async createConversation(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateConversationDto,
  ): Promise<SuccessResponse<ConversationSummary>> {
    const conversation = await this.conversations.createConversation(
      request.user.id,
      dto.message,
    );
    return successResponse(conversation);
  }

  @Delete('conversations/:id')
  async deleteConversation(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<{ id: number }>> {
    await this.conversations.deleteConversation(request.user.id, id);
    return successResponse({ id });
  }

  @Post('chat')
  async chat(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ChatDto,
  ): Promise<SuccessResponse<ChatResult>> {
    const result = await this.aiService.chat(
      request.user,
      dto.conversationId,
      dto.message,
      dto.requestId,
    );
    return successResponse(result);
  }
}
