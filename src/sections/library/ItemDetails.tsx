import { useApp } from "../../appState";
import { DetailsDialog } from "../../components/DetailsDialog";
import { count, formatDate } from "../../format";
import { useAttempt } from "../../useAttempt";
import { isToTell } from "../../useLibrary";
import { noteBody } from "./entryText";
import { ItemActions } from "./ItemActions";
import { ItemForm } from "./ItemForm";
import { planText } from "./plan";

/** Something to do. Notes open in the Library itself. */
export function ItemDetails({ id }: { id: string }) {
  const { library, projects, show, close } = useApp();
  const { error, attempt } = useAttempt();
  const item = library.items?.find((i) => i.id === id);
  if (!item) return null;
  const body = noteBody(item);
  const project = projects.items?.find((p) => p.id === item.projectId);
  const remove = async () => {
    await library.remove(id);
    close();
  };
  return (
    <DetailsDialog title={item.title} error={error} onEdit={() => show(<ItemForm item={item} />)} onRemove={remove} onClose={close}
      removeQuestion={`Remove ${item.title} from UOP?${item.task ? " Its task stays in LLM Scheduler." : ""}`}
      actions={<ItemActions {...{ item, attempt }} />}>
      {body && <p className="guide">{body}</p>}
      <dl className="facts">
        {item.link && <div><dt>Link</dt><dd className="mono">{item.link}</dd></div>}
        {project && <div><dt>Project</dt><dd>{project.name}</dd></div>}
        <div><dt>Takes</dt><dd>{item.minutes ? count(item.minutes, "minute") : "Not set"}</dd></div>
        <div><dt>Added</dt><dd>{formatDate(item.addedAt)}</dd></div>
        {item.doneAt !== null
          ? <div><dt>Done</dt><dd>{formatDate(item.doneAt)}</dd></div>
          : <div><dt>Planned</dt><dd>{planText(item)}</dd></div>}
        {item.task && item.doneAt !== null && (
          <div><dt>LLM Scheduler</dt><dd>{isToTell(item) ? "Its task will be done as soon as LLM Scheduler runs" : "Its task is done too"}</dd></div>
        )}
      </dl>
    </DetailsDialog>
  );
}
