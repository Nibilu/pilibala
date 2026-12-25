CREATE TABLE "tool_connection_account_binds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"service" text NOT NULL,
	"account_key" text NOT NULL,
	"bound_by_user_id" text,
	"bound_by_label" text,
	"bound_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tool_connection_account_binds" ADD CONSTRAINT "tool_connection_account_binds_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tool_connection_account_binds" ADD CONSTRAINT "tool_connection_account_binds_company_connection_fk" FOREIGN KEY ("company_id","connection_id") REFERENCES "public"."tool_connections"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tool_connection_account_binds_account_uq" ON "tool_connection_account_binds" USING btree ("company_id","connection_id","service","account_key");