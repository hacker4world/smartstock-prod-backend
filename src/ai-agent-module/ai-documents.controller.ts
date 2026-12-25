import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { aiDocumentMulterOptions } from '../common/multer/multer.config';
import { SuccessResponse } from '../common/utils/success-response';
import { AiDocumentsService } from './ai-documents.service';
import { CreateAiDocumentDto } from './dto/create-ai-document.dto';
import { ListAiDocumentsDto } from './dto/list-ai-documents.dto';
import { UpdateAiDocumentDto } from './dto/update-ai-document.dto';
import { AiDocument } from './entities/ai-document.entity';

@Controller('ai-agent/documents')
@UseGuards(JwtAuthGuard)
export class AiDocumentsController {
  constructor(private readonly aiDocumentsService: AiDocumentsService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', aiDocumentMulterOptions))
  create(
    @Body() createAiDocumentDto: CreateAiDocumentDto,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<SuccessResponse<AiDocument>> {
    if (!file) {
      throw new BadRequestException('Le fichier est obligatoire.');
    }
    return this.aiDocumentsService.create(createAiDocumentDto, file);
  }

  @Get()
  findAll(
    @Query() query: ListAiDocumentsDto,
  ): Promise<SuccessResponse<AiDocument[]>> {
    return this.aiDocumentsService.findAll(query);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<SuccessResponse<AiDocument>> {
    return this.aiDocumentsService.findOne(id);
  }

  @Patch(':id')
  @UseInterceptors(FileInterceptor('file', aiDocumentMulterOptions))
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateAiDocumentDto: UpdateAiDocumentDto,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<SuccessResponse<AiDocument>> {
    return this.aiDocumentsService.update(id, updateAiDocumentDto, file);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number): Promise<SuccessResponse<null>> {
    return this.aiDocumentsService.remove(id);
  }
}
