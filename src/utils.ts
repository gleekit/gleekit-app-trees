import type { Entry } from "./types";

export function compareNameNoCase(entryA: Entry, entryB: Entry) {
  const a = entryA.name.toLowerCase(),
    b = entryB.name.toLowerCase();
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortByName<input extends { name: string }>(
  items: input[]
): input[] {
  return items.sort(compareNameNoCase);
}

export function moveItem(item: any, srcArray: any[], destArray: any[]) {
  removeItem(item, srcArray);
  destArray.push(item);
}

export function removeItem(item: any, array: any[]) {
  // splice(-1, 1) would remove the last item instead.
  const index = array.indexOf(item);
  if (index !== -1) array.splice(index, 1);
}
