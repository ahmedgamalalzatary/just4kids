"use client";

import { useEffect } from "react";
import { ArrowLeft, LinkIcon, Loader2 } from "lucide-react";
import type { WebBookingInput, WebBookingOption, WebBookingView } from "@just4kids/contracts";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { AddressForm, AreaSearch, BarberFace, BotText, CountPicker, Row, Tile } from "@/components/web-booking-parts";
import { ApiError, errorMessage } from "@/lib/api/client";
import { type WebLanguage, WHATSAPP_ONLY_MENU_CHOICES, barberPhotoUrl, useWebBooking, useWebBookingAnswer, useWebBookingRestart, webBookingText } from "@/lib/web-booking";

/**
 * The booking website: the WhatsApp bot's own steps, one screen each, opened from the client's personal link. The bot's text is
 * shown as it is, and its numbered list becomes buttons; whatever is chosen is checked and saved by the bot exactly as in the chat.
 */
export function WebBookingScreen({ token }: { token: string }) {
  const screen = useWebBooking(token);
  const answer = useWebBookingAnswer(token);
  const restart = useWebBookingRestart(token);
  const view = screen.data;
  const language: WebLanguage = view?.language ?? "ar";
  const expired = [screen.error, answer.error].some(error => error instanceof ApiError && error.code === "LINK_EXPIRED");

  // Each new screen starts at the top, as a new chat message would.
  useEffect(() => { window.scrollTo({ top: 0 }); }, [view?.step, view?.message]);

  let body;
  if (expired) body = <Notice icon={<LinkIcon className="size-12 text-muted-foreground" />} lines={[webBookingText.ar.expired, webBookingText.en.expired]} />;
  else if (screen.isPending) body = <Notice icon={<Loader2 className="size-10 animate-spin text-muted-foreground" />} lines={[webBookingText.ar.loading]} />;
  else if (!view) body = <Notice lines={[errorMessage(screen.error)]} action={<Button onClick={() => void screen.refetch()}>{webBookingText[language].tryAgain}</Button>} />;
  else body = (
    <Step
      // A new step starts empty; the same step asked again (a missing address part) keeps what was typed, as the chat keeps it.
      key={view.step}
      view={view}
      token={token}
      busy={answer.isPending}
      onAnswer={input => answer.mutate(input)}
      onRestart={() => { answer.reset(); void restart(); }}
    />
  );

  return (
    <div dir={language === "ar" ? "rtl" : "ltr"} lang={view?.language ?? "ar"} className="min-h-dvh">
      <header className="border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center px-4 py-3"><Wordmark /></div>
      </header>
      <main className="mx-auto grid max-w-lg gap-4 px-4 pt-4 pb-16">
        {body}
        {answer.error && !expired && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-destructive">{answer.error instanceof ApiError && answer.error.status === 0 ? webBookingText[language].failed : errorMessage(answer.error)}</p>}
      </main>
    </div>
  );
}

function Notice({ icon, lines, action }: { icon?: React.ReactNode; lines: string[]; action?: React.ReactNode }) {
  return (
    <div role="status" className="grid justify-items-center gap-3 py-16 text-center animate-in fade-in">
      {icon}
      {lines.map(line => <p key={line} dir="auto" className="text-lg">{line}</p>)}
      {action}
    </div>
  );
}

type StepProps = { view: WebBookingView; token: string; busy: boolean; onAnswer: (input: WebBookingInput) => void; onRestart: () => void };

/** One screen of the bot: its text, then its options, or the number, area or address it asks for. */
function Step({ view, token, busy, onAnswer, onRestart }: StepProps) {
  const language: WebLanguage = view.language ?? "ar";
  const text = webBookingText[language];
  if (view.finished) {
    return (
      <div className="grid justify-items-center gap-6 py-12 text-center animate-in fade-in zoom-in-95">
        <BotText text={view.message} className="text-xl font-medium" />
        <Button variant="outline" size="lg" onClick={onRestart}>{text.startAgain}</Button>
      </div>
    );
  }
  const back = view.options.find(option => option.back);
  const options = view.options.filter(option => !option.back && !(view.step === "menu" && WHATSAPP_ONLY_MENU_CHOICES.has(option.choice)));
  const choose = (option: WebBookingOption) => onAnswer({ choice: option.choice });
  return (
    <fieldset disabled={busy} aria-busy={busy} className="grid gap-5 animate-in fade-in disabled:opacity-70">
      {back && <Button variant="ghost" className="-ms-3 justify-self-start" onClick={() => choose(back)}><ArrowLeft className="size-5 rtl:rotate-180" /> {text.back}</Button>}
      <BotText text={view.message} className={view.step === "language" ? "text-center text-lg" : "text-lg"} />
      {view.step === "adults" || view.step === "children" ? <CountPicker language={language} onSubmit={count => onAnswer({ count })} />
        : view.step === "area" ? <AreaSearch language={language} areas={view.areas ?? []} onPick={area => onAnswer({ area })} />
        : view.step === "address" ? <AddressForm language={language} kind={view.address ?? "home"} secondPhone={view.secondPhone ?? false} onSubmit={(address, mapsUrl, secondPhone) => onAnswer({ address, mapsUrl, ...(secondPhone === undefined ? {} : { secondPhone }) })} />
        : <Options step={view.step} options={options} token={token} language={language} onChoose={choose} />}
    </fieldset>
  );
}

/** Days and times as tiles, barbers with their photo, everything else as rows. */
function Options({ step, options, token, language, onChoose }: { step: string; options: WebBookingOption[]; token: string; language: WebLanguage; onChoose: (option: WebBookingOption) => void }) {
  if (step === "language" || step === "date" || step === "time") {
    const timed = step === "time";
    return (
      <div className={timed ? "grid grid-cols-3 gap-2" : "grid grid-cols-2 gap-3"}>
        {options.map(option => option.value || step === "language" ? <Tile key={option.choice} compact={timed} onClick={() => onChoose(option)}><span dir="auto">{option.label}</span></Tile> : null)}
        {options.filter(option => !option.value && step !== "language").map(option => <div key={option.choice} className="col-span-full"><Row onClick={() => onChoose(option)}>{option.label}</Row></div>)}
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      {options.map(option => (
        <Row key={option.choice} onClick={() => onChoose(option)} icon={option.barber?.photo ? <BarberFace src={barberPhotoUrl(token, option.barber.id)} name={option.barber.name} language={language} /> : undefined}>
          <span dir="auto">{option.label}</span>
        </Row>
      ))}
    </div>
  );
}
