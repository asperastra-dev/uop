import { api, type Item } from "../../api";
import { useApp } from "../../appState";
import { ScheduleForm } from "./ScheduleForm";

interface Props {
  item: Item;
  attempt: (work: () => Promise<unknown>) => Promise<void>;
}

export function ItemActions({ item, attempt }: Props) {
  const { library, show } = useApp();
  const setDone = (done: boolean) => void attempt(() => library.setDone(item, done));
  return (
    <>
      {item.link && (
        <button type="button" className="button" aria-label={`Open ${item.title}`}
          onClick={() => void attempt(() => api.openItemLink(item.id))}>Open</button>
      )}
      {item.doneAt !== null ? (
        <button type="button" className="button" aria-label={`Move ${item.title} back to do`} onClick={() => setDone(false)}>To do again</button>
      ) : (
        <>
          {!item.task && (
            <button type="button" className="button" aria-label={`Schedule ${item.title}`}
              onClick={() => show(<ScheduleForm item={item} />)}>Schedule</button>
          )}
          <button type="button" className="button primary" aria-label={`Mark ${item.title} as done`} onClick={() => setDone(true)}>Done</button>
        </>
      )}
    </>
  );
}

