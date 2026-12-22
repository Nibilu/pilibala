CREATE TABLE "connector_broker_enrollments" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"paused_at" timestamp with time zone,
	"paused_by_user_id" text,
	"status" text DEFAULT 'idle' NOT NULL,
	"last_error" text,
	"last_error_code" text,
	"last_attempt_at" timestamp with time zone,
	"next_attempt_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"broker_token_id" text,
	"broker_token_name" text,
	"broker_scope" text,
	"broker_mcp_url" text,
	"connection_id" uuid,
	"consecutive_health_failures" integer DEFAULT 0 NOT NULL,
	"escalated_failure_key" text,
	"escalated_at" timestamp with time zone,
	"last_enrolled_at" timestamp with time zone,
	"last_rotation_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connector_broker_enrollments" ADD CONSTRAINT "connector_broker_enrollments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;