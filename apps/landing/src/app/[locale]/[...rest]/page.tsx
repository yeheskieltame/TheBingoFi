import { notFound } from "next/navigation";

/** Anything below a valid locale that is not a real route is a 404 in that locale. */
export default function CatchAll(): never {
  notFound();
}
