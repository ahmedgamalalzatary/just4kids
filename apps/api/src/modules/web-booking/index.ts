import { Router } from "express";
import type { Request } from "express";
import { ZodError } from "zod";
import { webBookingInputSchema, webBookingViewSchema } from "@just4kids/contracts";
import { HttpError } from "../../lib/http-error.js";
import { applyWeb, render, webView } from "../whatsapp/flow.js";
import type { WhatsAppModule } from "../whatsapp/index.js";

// A link's key: 16 random bytes in base64url.
const LINK_KEY = /^[A-Za-z0-9_-]{22}$/;

/**
 * The booking website opened from the personal link in the WhatsApp bot's first message. Each screen is a step of the bot's own flow,
 * with the bot's texts; a request, cancellation or address change is saved and decided exactly as from the chat.
 */
export function createWebBooking(web: WhatsAppModule["web"]) {
  const router = Router();
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });

  async function opened(request: Request) {
    const key = String(request.params.token);
    const link = LINK_KEY.test(key) ? await web.open(key) : undefined;
    if (!link) throw new HttpError(404, "LINK_EXPIRED", "This link has expired. Send us a message on WhatsApp for a new link");
    return { key, link };
  }

  // The current screen. A website never used, finished, or left idle starts at the language list, as a first chat message does, and that screen is saved.
  router.get("/:token", async (request, response, next) => {
    try {
      const { key, link } = await opened(request);
      const context = await web.context(link.conversation);
      const turn = link.flow ? { state: link.flow, reply: render(link.flow, context) } : await web.save(key, link.conversation, applyWeb(null, null, context));
      response.json({ view: webBookingViewSchema.parse(webView(turn, context)) });
    } catch (error) { next(error); }
  });

  // One answer to the current screen, checked by the bot's flow; the next screen. An answer to a screen that has since restarted
  // (left idle) is not applied: the language list comes back, as the chat answers any message after a long silence.
  router.post("/:token", async (request, response, next) => {
    try {
      const input = webBookingInputSchema.parse(request.body);
      const { key, link } = await opened(request);
      const context = await web.context(link.conversation);
      const saved = await web.save(key, link.conversation, applyWeb(link.flow, link.flow ? input : null, context));
      response.json({ view: webBookingViewSchema.parse(webView(saved, context, link.flow)) });
    } catch (error) { next(error instanceof ZodError ? new HttpError(400, "INVALID_INPUT", "Invalid answer") : error); }
  });

  // A barber's photo, as the chat sends it with the barber's name.
  router.get("/:token/barbers/:id/photo", async (request, response, next) => {
    try {
      await opened(request);
      const photo = await web.photo(String(request.params.id));
      if (!photo) throw new HttpError(404, "PHOTO_NOT_FOUND", "No photo");
      response.set("Cache-Control", "private, max-age=3600").type(photo.mimetype).send(photo.data);
    } catch (error) { next(error); }
  });
  return router;
}
