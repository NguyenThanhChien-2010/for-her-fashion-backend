
import { Module } from '@nestjs/common';
import { ProductsService } from './catalog/products.service';
import { AdminProductsController } from './admin/admin-products.controller';
import { PublicProductsService } from './catalog/public-products.service';
import { PublicProductsController } from './catalog/public-products.controller';

import { PublicProductsFiltersService } from './catalog/public-products-filters.service';
import { PublicProductVariantsController } from './variants/public-product-variants.controller';
import { PublicProductVariantsService } from './variants/public-product-variants.service';
import { RecentlyViewedProductsController } from './recently-viewed/recently-viewed-products.controller';
import { RecentlyViewedProductsService } from './recently-viewed/recently-viewed-products.service';
import { ProductOptionsService } from './options/product-options.service';
import {
  AdminColorsController,
  AdminSizesController,
} from './admin/admin-product-options.controller';
import { ProductVariantsService } from './variants/product-variants.service';
import { AdminProductVariantsController } from './admin/admin-product-variants.controller';
import { AdminVariantsController } from './admin/admin-variants.controller';
import { VariantPatchService } from './variants/variant-patch.service';
import { SizeChartsService } from './size-charts/size-charts.service';
import { AdminSizeChartsController } from './admin/admin-size-charts.controller';
import { PublicSizeChartService } from './size-charts/public-size-chart.service';
import { PublicSizeChartController } from './size-charts/public-size-chart.controller';
@Module({
  controllers: [
    // Admin Products
    AdminProductsController,

    // Public Products
    PublicProductsController,
    PublicProductVariantsController,
    RecentlyViewedProductsController,

    // Colors & Sizes
    AdminColorsController,
    AdminSizesController,

    // Product Variants
    AdminProductVariantsController,
    AdminVariantsController,

    // Admin Size Charts
    AdminSizeChartsController,

    // Public Size Charts
    PublicSizeChartController,
  ],

  providers: [
    // Admin Products
    ProductsService,

    // Public Products
    PublicProductsService,
    PublicProductsFiltersService,
    PublicProductVariantsService,
    RecentlyViewedProductsService,

    // Colors & Sizes
    ProductOptionsService,

    // Product Variants
    ProductVariantsService,
    VariantPatchService,

    // Admin Size Charts
    SizeChartsService,

    // Public Size Charts
    PublicSizeChartService,
  ],

  exports: [
    ProductsService,
    PublicProductsService,
    PublicProductsFiltersService,
    ProductOptionsService,
    ProductVariantsService,
    SizeChartsService,
    PublicSizeChartService,
  ],
})
export class ProductsModule {}
