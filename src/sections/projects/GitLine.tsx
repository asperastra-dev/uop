import { Icon } from "../../components/Icon";
import { formatDate } from "../../format";
import type { RepositoryState } from "../../useGit";

export function gitText(state: RepositoryState): string {
  if (state === undefined) return "Checking";
  if (state === null) return "Not in Git";
  if (state.failed) return "Git could not read this folder";
  const open = [
    state.changed > 0 && `${state.changed} uncommitted`,
    state.unpushed !== null && state.unpushed > 0 && `${state.unpushed} not pushed`,
  ].filter(Boolean);
  if (open.length > 0) return open.join(", ");
  if (!state.lastCommit) return "No commits yet";
  return state.unpushed === null ? "All committed, no remote" : "All committed and pushed";
}

/** Whether there is work that exists on this computer only, or not even in a commit. */
const isOpen = (state: RepositoryState) => !!state && !state.failed && (state.changed > 0 || !!state.unpushed);

/** One line on the card of a project: what is not saved yet, and the day of the last commit. */
export function GitLine({ state }: { state: RepositoryState }) {
  const last = state?.lastCommit;
  return (
    <div className={`git-line ${isOpen(state) ? "open" : ""}`}>
      <span className="truncate" title={gitText(state)}>{gitText(state)}</span>
      {last && (
        <span className="git-date" title={`Last commit: ${last.subject}`}>
          <Icon name="commit" /><span className="visually-hidden">Last commit </span>{formatDate(last.at).split(",")[0]}
        </span>
      )}
    </div>
  );
}
