-- Create a zeroed inventory record for existing variants that do not have one.
-- Existing inventory quantities and synchronization state are left unchanged.
INSERT INTO `inventories` (
    `variantId`,
    `quantity`,
    `version`,
    `sourceQuantity`,
    `lastConfirmedAt`,
    `sourceVersion`,
    `syncStatus`,
    `updatedAt`
)
SELECT
    `variants`.`id`,
    0,
    1,
    NULL,
    NULL,
    NULL,
    'PENDING',
    CURRENT_TIMESTAMP(3)
FROM `product_variants` AS `variants`
LEFT JOIN `inventories` AS `existing`
    ON `existing`.`variantId` = `variants`.`id`
WHERE `existing`.`variantId` IS NULL;
