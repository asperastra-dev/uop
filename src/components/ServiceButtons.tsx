import { useState } from "react";
import { api, type Service } from "../api";
import { joinArgs } from "../sections/services/commandLine";
import { isWebAddress } from "../sections/services/portService";
import type { useAttempt } from "../useAttempt";
import type { ServicesState } from "../useServices";
import { ConfirmDialog } from "./ConfirmDialog";

interface Props {
  service: Service;
  services: ServicesState;
  attempt: ReturnType<typeof useAttempt>["attempt"];
}

export function ServiceButtons({ service, services, attempt }: Props) {
  const [confirming, setConfirming] = useState<"stop" | "restart" | null>(null);
  const busy = services.busy(service.id);
  const { managed, stoppable } = services.status(service);
  return (
    <>
      {service.address && isWebAddress(service.address) && (
        <button type="button" className="button" aria-label={`Open ${service.name}`}
          disabled={services.silent(service.id)} title={services.silent(service.id) ? "Nothing answers at the address" : undefined}
          onClick={() => void attempt(() => api.openService(service.id))}>Open</button>
      )}
      {stoppable || busy === "restarting" ? (
        <>
          {service.launch && (
            <button type="button" className="button" disabled={busy !== undefined} aria-label={`Restart ${service.name}`}
              onClick={() => setConfirming("restart")}>{busy === "restarting" ? "Restarting" : "Restart"}</button>
          )}
          <button type="button" className="button" disabled={busy !== undefined} aria-label={`Stop ${service.name}`}
            onClick={() => setConfirming("stop")}>{busy === "stopping" ? "Stopping" : "Stop"}</button>
        </>
      ) : (
        service.launch && (
          <button type="button" className="button primary" disabled={busy !== undefined} aria-label={`Launch ${service.name}`}
            onClick={() => void attempt(() => services.launch(service.id))}>{busy === "launching" ? "Launching" : "Launch"}</button>
        )
      )}
      {/* The question goes away if the service ends on its own meanwhile. */}
      {confirming && stoppable && (
        <ConfirmDialog title={`${confirming === "stop" ? "Stop" : "Restart"} ${service.name}?`}
          text={`${managed ? "This ends it with every process it started. Work it has not saved can be lost."
            : `UOP did not start what answers there now. This runs “${joinArgs([service.launch!.program, ...service.launch!.stopArgs])}”.`}${
            confirming === "restart" ? " Then UOP launches it again." : ""}`}
          confirmLabel={confirming === "stop" ? "Stop service" : "Restart service"} cancelLabel="Keep running"
          onConfirm={() => void attempt(() => services[confirming](service.id))} onClose={() => setConfirming(null)} />
      )}
    </>
  );
}
