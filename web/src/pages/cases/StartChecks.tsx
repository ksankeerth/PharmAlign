// A received case waits until a Case Officer starts its checks. Starting asks the server for a
// pipeline run; the server then runs the stages and the agents, and the case moves to "AI checks".
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api";
import { toProblem } from "../../api/errors";
import { useSession } from "../../app/session";
import { Button, useToast } from "../../components";
import { actsAs } from "../../lib/roles";

/** Statuses where no run has started yet. */
export const WAITING_FOR_CHECKS = new Set(["intake"]);

export function StartChecksButton({ caseId, status, onStarted }: { caseId: string; status: string; onStarted?: () => void }) {
  const { view } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (!actsAs(view, "case_officer") || !WAITING_FOR_CHECKS.has(status)) return null;
  const start = async () => {
    setBusy(true);
    try {
      await api.startPipelineRun(caseId, { reason: "A case officer started the checks on a received case." });
      toast.success(`Checks started on ${caseId}`);
      onStarted?.();
      navigate(`/cases/${caseId}/checks`);
    } catch (e) {
      toast.error(toProblem(e).detail ?? toProblem(e).title ?? "The checks could not start.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="primary" icon="play" loading={busy} onClick={() => void start()}>
      Run the AI checks
    </Button>
  );
}
