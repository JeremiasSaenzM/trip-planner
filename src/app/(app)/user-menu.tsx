import { getCurrentUser } from "@/lib/auth";

import { signOut } from "./actions";

// Reads the session, so the layout renders it inside <Suspense>.
export async function UserMenu() {
  const user = await getCurrentUser();

  return (
    <div className="flex min-w-0 items-center gap-3">
      {/* Not between md and lg: the top nav takes that room, and what's
          left would show a few letters and an ellipsis. */}
      <span className="hidden truncate text-sm text-zinc-600 sm:inline md:hidden lg:inline dark:text-zinc-400">
        {user.email}
      </span>
      {/* A plain <form> with a Server Action works even before JavaScript loads. */}
      <form action={signOut} className="shrink-0">
        <button
          type="submit"
          className="rounded-lg px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
