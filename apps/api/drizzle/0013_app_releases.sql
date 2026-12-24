CREATE TABLE "app_releases" (
	"app" text NOT NULL,
	"platform" text NOT NULL,
	"native_version" integer NOT NULL,
	"url" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_releases_app_platform_native_version_pk" PRIMARY KEY("app","platform","native_version")
);
