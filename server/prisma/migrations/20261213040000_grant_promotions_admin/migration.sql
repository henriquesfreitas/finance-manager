UPDATE "admin_users"
SET "permissions" = array_append("permissions", 'PROMOTIONS'::"AppPermission")
WHERE "username" = 'admin_finance'
  AND NOT ('PROMOTIONS'::"AppPermission" = ANY("permissions"));
