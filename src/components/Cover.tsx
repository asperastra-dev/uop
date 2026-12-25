import { useEffect, useState } from "react";
import { initials } from "../format";

/** A project image, or the initials of the name when there is none to show. */
export function Cover({ name, src }: { name: string; src: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (src && !failed) {
    return <img className="cover" src={src} alt="" onError={() => setFailed(true)} />;
  }
  return (
    <div className="cover-empty" aria-hidden="true">
      <span>{initials(name)}</span>
    </div>
  );
}
