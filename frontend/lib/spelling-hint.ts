import type { Lint, WorkerLinter } from "harper.js";

let loading: Promise<WorkerLinter> | undefined;
/** About 8 MB, so it loads only when someone starts to type. */
function load() {
  loading ??= (async () => {
    const [harper, { binary }] = await Promise.all([
      import("harper.js"),
      import("harper.js/binary"),
    ]);
    // Harper would fetch this file several times over, and its worker stops for
    // good if one of them fails. One download here can fail and be tried again.
    const file = await fetch(String(binary.url));
    if (!file.ok) throw new Error(`Spelling tool: ${file.status}`);
    const url = URL.createObjectURL(await file.blob());
    return new harper.WorkerLinter({
      binary: harper.createBinaryModuleFromUrl(url),
      dialect: harper.Dialect.Indian,
    });
  })().catch((e) => {
    loading = undefined;
    throw e;
  });
  return loading;
}

/** An unknown capitalised word inside a sentence is most likely a name. */
function isName(lint: Lint, text: string) {
  return (
    lint.lint_kind() === "Spelling" &&
    /^\p{Lu}/u.test(lint.get_problem_text()) &&
    !/(^|[.!?\n])\s*$/.test([...text].slice(0, lint.span().start).join(""))
  );
}

/**
 * Whether the text looks wrong. Runs in this browser, and nothing is sent. It
 * is only a hint: it misses mistakes, and its own fixes are not good enough.
 */
export async function looksWrong(text: string) {
  const linter = await load();
  const lints = await linter.lint(text, { language: "plaintext" });
  try {
    return lints.some((lint) => !isName(lint, text));
  } finally {
    for (const lint of lints) lint.free();
  }
}
