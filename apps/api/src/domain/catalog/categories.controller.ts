import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '@marinoscar/platform-api/identity';
import { CATEGORIES } from '@app/shared';

/** `/api/categories`: the registry in `@app/shared`, for clients that do not bundle it. */
@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  @Get()
  @Auth({ permissions: ['inventory:read'] })
  @ApiOperation({ summary: 'The current category definitions and their attributes' })
  list() {
    return CATEGORIES.map(({ upgrades: _upgrades, ...definition }) => definition);
  }
}
