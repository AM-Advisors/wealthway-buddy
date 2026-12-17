const TRANSCRIPT = [
  "Running a fund means setup, investors, documents and money. Harmonious keeps all of it in one place.",
  "Home shows every fund you manage: investors, money committed and received, setup progress, and what is waiting on you.",
  "Open a fund to see how far along it is. The Overview always names your next step.",
  "Fund details, fees and terms, and your team live in Settings. You enter them, review them and approve them yourself.",
  "Add investors yourself or share one link. Then see exactly which step each investor is on, from verification to funding.",
  "Upload or generate fund documents and approve them for investors. Everything waiting for your decision is in one list.",
  "Money shows bank details, money received, capital calls and distributions. Nothing sends money on its own.",
  "Try the demo fund yourself, or ask us to show you with your own fund.",
] as const;

export function DemoVideo({
  src,
  poster,
  captions,
}: {
  src: string;
  poster: string;
  captions: string;
}) {
  return (
    <section aria-labelledby="demo-video-title" className="mx-auto max-w-5xl px-4 pt-14">
      <h2 id="demo-video-title" className="text-3xl leading-tight">
        Watch the 90-second demo
      </h2>
      <p className="mt-3 text-base text-muted-foreground">
        A quick introduction for prospects and fund managers, with narration, captions and fictional
        fund details.
      </p>
      <video
        aria-label="Harmonious fund manager demo"
        className="mt-6 aspect-video w-full rounded-2xl border bg-primary"
        controls
        playsInline
        preload="none"
        poster={poster}
        crossOrigin="anonymous"
      >
        <source src={src} type="video/mp4" />
        <track kind="captions" src={captions} srcLang="en" label="English" />
        Your browser does not support video playback. <a href={src}>Open the demo video</a>.
      </video>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline underline-offset-4"
        >
          Open video in a new tab
        </a>
        <p className="text-muted-foreground">All names and figures in the demo are fictional.</p>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Captions are included in the picture, so you can watch without sound.
      </p>
      <details className="mt-5 rounded-xl border bg-card p-5">
        <summary className="cursor-pointer text-base font-medium">
          Read the video transcript
        </summary>
        <div className="mt-4 space-y-3 text-base text-muted-foreground">
          {TRANSCRIPT.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </details>
    </section>
  );
}
