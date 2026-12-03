INSERT INTO "permissions" ("code") VALUES ('suppliers:operate');

INSERT INTO "role_family_permissions" ("family", "permission_id")
SELECT 'SALES'::"role_family", "id" FROM "permissions" WHERE "code" = 'suppliers:operate';
