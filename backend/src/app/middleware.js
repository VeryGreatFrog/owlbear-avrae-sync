import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { app } from "./app.js";
app.use((req, res, next) => {
    console.info(`API: Request for URL "${req.url}" received.`);
    res.setHeader("Permissions-Policy", "fullscreen=('self'), accelerometer=(), autoplay=(), camera=(), geolocation=('self'), gyroscope=(), interest-cohort=(), magnetometer=(), microphone=(), payment=(), sync-xhr=()");
    next();
});
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use(cookieParser());
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            "default-src": ["'self'"],
            "img-src": ["https://cdn.discordapp.com", "*", "'self'", "data: 'self'"],
            "script-src": ["'self'", "'sha256-reBsRZd5I88opZSwT59Ir+QlBhrEhdRJ1aQUr4GXhyw='", "https://www.googletagmanager.com", "https://cdn.jsdelivr.net"],
            "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdn.jsdelivr.net"],
            "font-src": ["'self'", "data: https://fonts.gstatic.com", "https://cdn.jsdelivr.net"],
            "connect-src": ["'self'", "https://discord.com", "*.google-analytics.com", "https://cdn.jsdelivr.net"],
            "worker-src": ["'self'", "blob:"],
            "frame-ancestors": ["'self'", "https://www.owlbear.rodeo"]
        },
        useDefaults: true
    },
    crossOriginResourcePolicy: {
        policy: "cross-origin"
    }
}));
app.disable("x-powered-by");
app.use(rateLimit({
    windowMs: 1000, // 1 second
    max: 100 // requests per IP
}));
app.use(cors());
app.use(compression());
// Express only treats this as an error handler with all four parameters
app.use((err, _req, res, _next) => {
    console.error("critical", err);
    res.status(500).json({ error: "An unknown error occurred." });
});
process.on("unhandledRejection", (err, origin) => {
    console.error("critical", `Unhandled rejection: ${err}; From: ${origin} `);
});
process.on("uncaughtException", (err, origin) => {
    console.error("critical", `Uncaught exception: ${err}. From: ${origin}`);
});
