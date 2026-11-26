import Link from "next/link";

export default function NotFound() {
  return (
    <div className="turf-lines grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="font-display text-7xl font-semibold text-neon">404</p>
        <h1 className="h-display mt-3 text-2xl">Off the pitch</h1>
        <p className="mt-2 text-muted">That page doesn't exist or you don't have access to it.</p>
        <Link href="/" className="focus-ring mt-6 inline-flex h-11 items-center rounded-xl bg-neon px-5 font-semibold text-neon-ink">Back home</Link>
      </div>
    </div>
  );
}
