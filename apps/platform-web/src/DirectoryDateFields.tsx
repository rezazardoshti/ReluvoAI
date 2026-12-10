const dateFormatter = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
});

export function showDirectoryDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : null;
}

export function directoryForm(form: HTMLFormElement) {
  const params = new URLSearchParams();
  for (const [key, value] of new FormData(form)) {
    if (typeof value === 'string' && value.trim()) params.set(key, value.trim());
  }
  return params;
}

export function DirectoryDateFields({
  prefix,
  params,
}: {
  prefix: string;
  params: URLSearchParams;
}) {
  return (
    <>
      <div>
        <label htmlFor={prefix + '-from'}>Von</label>
        <input
          id={prefix + '-from'}
          name="from"
          type="date"
          defaultValue={params.get('from') ?? ''}
        />
      </div>
      <div>
        <label htmlFor={prefix + '-to'}>Bis</label>
        <input id={prefix + '-to'} name="to" type="date" defaultValue={params.get('to') ?? ''} />
      </div>
      <div>
        <label htmlFor={prefix + '-sort'}>Sortierung</label>
        <select id={prefix + '-sort'} name="sort" defaultValue={params.get('sort') ?? 'newest'}>
          <option value="newest">Neueste zuerst</option>
          <option value="oldest">Älteste zuerst</option>
        </select>
      </div>
    </>
  );
}
