CREATE TABLE `banners` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `fileId` INTEGER NOT NULL,
  `title` VARCHAR(200) NULL,
  `description` TEXT NULL,
  `buttonText` VARCHAR(100) NULL,
  `linkUrl` VARCHAR(2048) NULL,
  `position` ENUM('HOME_HERO', 'HOME_AO_DAI', 'HOME_GALLERY') NOT NULL,
  `sortOrder` INTEGER NOT NULL DEFAULT 0,
  `isActive` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  INDEX `banners_position_isActive_sortOrder_idx`(`position`, `isActive`, `sortOrder`),
  INDEX `banners_fileId_idx`(`fileId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `banners`
  ADD CONSTRAINT `banners_fileId_fkey`
  FOREIGN KEY (`fileId`) REFERENCES `files`(`id`)
  ON DELETE RESTRICT ON UPDATE CASCADE;
