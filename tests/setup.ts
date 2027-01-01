import dotenv from "dotenv";

dotenv.config();
process.env.NODE_ENV = "test";
process.env.FLUTTERWAVE_PUBLIC_KEY ??= "FLWPUBK_TEST-test";
process.env.FLUTTERWAVE_SECRET_KEY ??= "FLWSECK_TEST-test";
process.env.FLUTTERWAVE_WEBHOOK_HASH = "test-webhook-hash";
process.env.FLUTTERWAVE_BASE_URL ??= "https://api.flutterwave.com/v3";
process.env.REDIS_URL ??= "redis://localhost:6379";
