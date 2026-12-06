-- paperclip:migration-compat requires_staging: the previous release reads environmentId from projects.execution_workspace_policy, and this migration moves it into projects.environment_id and removes it from the JSON; upstream drops and re-adds the column in 0466/0467 within the same release, so apply with the previous release stopped.
ALTER TABLE "projects" ADD COLUMN "environment_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_environment_id_environments_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environments"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
UPDATE "projects" p
SET "environment_id" = e."id", "execution_workspace_policy" = p."execution_workspace_policy" - 'environmentId'
FROM "environments" e
WHERE lower(p."execution_workspace_policy" ->> 'environmentId') = e."id"::text;
