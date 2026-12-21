import { Body, Controller, Post } from '@nestjs/common';
import { AiService, ChatResult } from './ai.service';
import { ChatDto } from './dto/chat.dto';
import { successResponse, SuccessResponse } from '../utils/success-response';

@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('chat')
  async chat(@Body() dto: ChatDto): Promise<SuccessResponse<ChatResult>> {
    const result = await this.aiService.chat(dto.message);
    return successResponse(result);
  }
}
