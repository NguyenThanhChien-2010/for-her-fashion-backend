
import { Module } from '@nestjs/common';

import { AdminCategoriesController } from './admin/admin-categories.controller';
import { CategoriesService } from './catalog/categories.service';
import { CategoriesController } from './public/categories.controller';

@Module({
  controllers: [
    CategoriesController,
    AdminCategoriesController,
  ],
  providers: [CategoriesService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
