import styles from './product-categories.module.css';

export default function ProductCategoriesField({ categories, form, setForm, disabled }) {
  const additionalOptions = categories.filter(({ id }) => String(id) !== form.category_id);

  return <>
    <label>Kategori utama
      <select value={form.category_id} required disabled={disabled} onChange={(event) => {
        const primary = event.target.value;
        setForm((current) => {
          const { category_id: previous, additionalCategoryIds } = current;
          const remaining = additionalCategoryIds.filter((id) => id !== primary);
          if (previous && additionalCategoryIds.includes(primary)) remaining.push(previous);
          return { ...current, category_id: primary, additionalCategoryIds: remaining };
        });
      }}>
        <option value="">Pilih kategori</option>
        {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {additionalOptions.length > 0 && <details className={styles.additional}>
      <summary>
        Kategori tambahan{form.additionalCategoryIds.length > 0 && ` (${form.additionalCategoryIds.length})`}
      </summary>
      <div className={styles.options} role="group" aria-label="Kategori tambahan">
        {additionalOptions.map(({ id, name }) => {
          const value = String(id);
          return <label key={id}>
            <input type="checkbox" checked={form.additionalCategoryIds.includes(value)} disabled={disabled} onChange={(event) => {
              const checked = event.target.checked;
              setForm((current) => ({
                ...current,
                additionalCategoryIds: checked
                  ? [...current.additionalCategoryIds, value]
                  : current.additionalCategoryIds.filter((selected) => selected !== value),
              }));
            }} />
            {name}
          </label>;
        })}
      </div>
    </details>}
  </>;
}
