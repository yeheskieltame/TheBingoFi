"use client";

import { useId, useState } from "react";

interface SearchFormProps {
  readonly label: string;
  readonly placeholder?: string;
  /** Starting value; remount (key) to reset it. */
  readonly initial: string;
  readonly onSubmit: (value: string) => void;
}

export function SearchForm({ label, placeholder, initial, onSubmit }: SearchFormProps) {
  const [value, setValue] = useState(initial);
  const id = useId();

  return (
    <form
      role="search"
      className="mb-3 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value.trim());
      }}
    >
      <div className="flex flex-col">
        <label className="label" htmlFor={id}>
          {label}
        </label>
        <input
          id={id}
          type="search"
          className="input w-80 max-w-full"
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      <button type="submit" className="btn btn-primary">
        Search
      </button>
      {initial ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            setValue("");
            onSubmit("");
          }}
        >
          Clear
        </button>
      ) : null}
    </form>
  );
}
