import { useEffect, useRef, useState, type FormEvent } from "react";
import "./App.css";

const defaultBackgroundColor = "#99a3a6";

type BlogPost = {
  id: number;
  title: string;
  content: string;
  authorName: string | null;
  createdAt: string;
};

type PostComment = {
  id: number;
  authorName: string;
  content: string;
  createdAt: string;
};

type CurrentUser = {
  id: number;
  authorName: string;
};

export default function App() {
  const [backgroundColor, setBackgroundColor] = useState(defaultBackgroundColor);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [commentsByPost, setCommentsByPost] = useState<Record<number, PostComment[]>>({});
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [openPostId, setOpenPostId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("Loading posts...");
  const [commentStatus, setCommentStatus] = useState("");
  const [postStatus, setPostStatus] = useState("");
  const [logoutStatus, setLogoutStatus] = useState("");
  const colorInput = useRef<HTMLInputElement>(null);

  function loadAppearance(owner: string) {
    try {
      const saved = localStorage.getItem(`blog-appearance-${owner}`);
      if (!saved) {
        setBackgroundColor(defaultBackgroundColor);
        setIsDarkMode(false);
        return;
      }

      const appearance = JSON.parse(saved) as { backgroundColor?: unknown; isDarkMode?: unknown };
      setBackgroundColor(
        typeof appearance.backgroundColor === "string" &&
          /^#[0-9a-f]{6}$/i.test(appearance.backgroundColor)
          ? appearance.backgroundColor
          : defaultBackgroundColor,
      );
      setIsDarkMode(appearance.isDarkMode === true);
    } catch (error) {
      console.error("Could not load appearance preferences.", error);
      setStatus("Could not load your appearance settings.");
    }
  }

  function saveAppearance(owner: string, color: string, darkMode: boolean) {
    try {
      localStorage.setItem(
        `blog-appearance-${owner}`,
        JSON.stringify({ backgroundColor: color, isDarkMode: darkMode }),
      );
    } catch (error) {
      console.error("Could not save appearance preferences.", error);
      setCommentStatus("Could not save your appearance settings in this browser.");
    }
  }

  useEffect(() => {
    let active = true;

    async function loadBlog() {
      try {
        const postsResponse = await fetch("/api/v1/posts");
        if (!postsResponse.ok) {
          throw new Error(`Could not load posts: ${postsResponse.status}`);
        }
        const loadedPosts: BlogPost[] = await postsResponse.json();
        if (!active) return;
        setPosts(loadedPosts);

        const [loadedComments, userResponse] = await Promise.all([
          Promise.all(
            loadedPosts.map(async (post) => {
              const response = await fetch(`/api/v1/posts/${post.id}/comments`);
              if (!response.ok) {
                throw new Error(`Could not load comments for post ${post.id}: ${response.status}`);
              }
              return [post.id, await response.json() as PostComment[]] as const;
            }),
          ),
          fetch("/api/v1/auth/me"),
        ]);
        if (!active) return;

        setCommentsByPost(Object.fromEntries(loadedComments));
        if (userResponse.ok) {
          const user = await userResponse.json() as CurrentUser;
          setCurrentUser(user);
          loadAppearance(`user-${user.id}`);
        } else if (userResponse.status === 401) {
          setCurrentUser(null);
          loadAppearance("guest");
        } else {
          throw new Error(`Could not check sign-in status: ${userResponse.status}`);
        }
        setStatus(loadedPosts.length ? "" : "No posts yet.");
      } catch (error) {
        if (active) {
          setStatus("Could not load the blog. Please try again.");
          console.error(error);
        }
      }
    }

    loadBlog();
    return () => {
      active = false;
    };
  }, []);

  async function addComment(event: FormEvent<HTMLFormElement>, postId: number) {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;

    setCommentStatus("");
    try {
      const response = await fetch(`/api/v1/posts/${postId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (response.status === 401) {
        setCurrentUser(null);
        setCommentStatus("Please log in to add a comment.");
        return;
      }
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? `Could not add comment: ${response.status}`);
      }

      const comment: PostComment = await response.json();
      setCommentsByPost((current) => ({
        ...current,
        [postId]: [...(current[postId] ?? []), comment],
      }));
      setDraft("");
      setOpenPostId(null);
    } catch (error) {
      setCommentStatus("Could not add the comment. Please try again.");
      console.error(error);
    }
  }

  async function addPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const title = String(formData.get("title") ?? "").trim();
    const content = String(formData.get("content") ?? "").trim();
    const tags = String(formData.get("tags") ?? "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);

    setPostStatus("");
    try {
      const response = await fetch("/api/v1/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content, tags }),
      });
      if (response.status === 401) {
        setCurrentUser(null);
        setPostStatus("Your login has expired. Please log in again to create a post.");
        return;
      }
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? `Could not create post: ${response.status}`);
      }

      const post: BlogPost = await response.json();
      setPosts((currentPosts) => [post, ...currentPosts]);
      setCommentsByPost((currentComments) => ({ ...currentComments, [post.id]: [] }));
      form.reset();
      setPostStatus("Post published.");
    } catch (error) {
      setPostStatus("Could not create the post. Please try again.");
      console.error(error);
    }
  }

  async function logOut() {
    setLogoutStatus("");
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST" });
      if (!response.ok) {
        throw new Error(`Could not log out: ${response.status}`);
      }

      setCurrentUser(null);
      loadAppearance("guest");
      setLogoutStatus("You are signed out.");
    } catch (error) {
      setLogoutStatus("Could not log out. Please try again.");
      console.error(error);
    }
  }

  const actionButtonColor = isDarkMode
    ? "color-mix(in srgb, #202124 50%, white)"
    : `color-mix(in srgb, ${backgroundColor} 55%, white)`;

  return (
    <main
      className={`blog${isDarkMode ? " dark-mode" : ""}`}
      style={{ backgroundColor: isDarkMode ? "#202124" : backgroundColor }}
    >
      <nav className="top-bar" aria-label="Main navigation">
        <div className="appearance-controls" aria-label="Appearance settings">
          <button
            className="primary-button"
            style={{ backgroundColor: actionButtonColor }}
            type="button"
            onClick={() => colorInput.current?.click()}
          >
            Change color
          </button>
          <input
            ref={colorInput}
            className="color-input"
            type="color"
            aria-label="Choose blog background color"
            value={backgroundColor}
            onChange={(event) => {
              const color = event.target.value;
              setBackgroundColor(color);
              setIsDarkMode(false);
              saveAppearance(currentUser ? `user-${currentUser.id}` : "guest", color, false);
            }}
          />
          <button
            className="primary-button"
            style={{ backgroundColor: actionButtonColor }}
            type="button"
            onClick={() => {
              const nextMode = !isDarkMode;
              setIsDarkMode(nextMode);
              const nextBackgroundColor = nextMode ? backgroundColor : defaultBackgroundColor;
              setBackgroundColor(nextBackgroundColor);
              saveAppearance(
                currentUser ? `user-${currentUser.id}` : "guest",
                nextBackgroundColor,
                nextMode,
              );
            }}
          >
            Switch to {isDarkMode ? "light" : "dark"} mode
          </button>
        </div>
        <div className="account-controls">
          {currentUser ? (
            <>
              <span className="signed-in">Signed in as {currentUser.authorName}</span>
              <button
                className="primary-button"
                style={{ backgroundColor: actionButtonColor }}
                type="button"
                onClick={logOut}
              >
                Log out
              </button>
            </>
          ) : (
            <a href="/login">Log in</a>
          )}
          {logoutStatus && <span role="status">{logoutStatus}</span>}
        </div>
      </nav>

      <div className="blog-content">
        <h1>My Blog</h1>
        {!currentUser && (
          <p className="account-status">
            <a href="/login">Log in</a> to add comments.
          </p>
        )}
        <p role="status">{status}</p>

        {currentUser && (
          <details className="create-post">
            <summary>Create a post</summary>
            <form onSubmit={addPost}>
              <label htmlFor="post-title">Title</label>
              <input
                id="post-title"
                name="title"
                type="text"
                pattern="[A-Z].*"
                title="Title must start with a capital letter."
                required
              />
              <label htmlFor="post-content">Content</label>
              <textarea id="post-content" name="content" required />
              <label htmlFor="post-tags">Tags (comma-separated, optional)</label>
              <input id="post-tags" name="tags" type="text" />
              <button
                className="publish-button"
                type="submit"
              >
                Publish post
              </button>
            </form>
            <p role="status">
              {postStatus}
              {postStatus.includes("log in") && <> <a href="/login">Log in</a></>}
            </p>
          </details>
        )}

        <section aria-label="Blog posts">
          {posts.map((post) => (
            <article className="post" key={post.id}>
              <h2>{post.title}</h2>
              <p className="post-author">By {post.authorName ?? "Unknown author"}</p>
              <p className="post-content">{post.content}</p>
              <time dateTime={post.createdAt}>
                Posted on {new Date(post.createdAt).toLocaleString([], {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>

              <section className="comments" aria-label={`Comments on ${post.title}`}>
                <h3>Comments</h3>
                {(commentsByPost[post.id] ?? []).length === 0 ? (
                  <p>No comments yet.</p>
                ) : (
                  <ul>
                    {(commentsByPost[post.id] ?? []).map((comment) => (
                      <li key={comment.id}>
                        <strong>{comment.authorName}</strong>
                        <p>{comment.content}</p>
                        <time dateTime={comment.createdAt}>
                          {new Date(comment.createdAt).toLocaleString([], {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </time>
                      </li>
                    ))}
                  </ul>
                )}

                {currentUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPostId(openPostId === post.id ? null : post.id);
                        setDraft("");
                        setCommentStatus("");
                      }}
                    >
                      {openPostId === post.id ? "Cancel" : "Add a comment"}
                    </button>
                    {openPostId === post.id && (
                      <form onSubmit={(event) => addComment(event, post.id)}>
                        <label htmlFor={`comment-${post.id}`}>Write your comment</label>
                        <textarea
                          id={`comment-${post.id}`}
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          maxLength={2000}
                          required
                        />
                        <button type="submit">Post comment</button>
                      </form>
                    )}
                  </>
                ) : (
                  <a href="/login">Log in to comment</a>
                )}
              </section>
            </article>
          ))}
        </section>
        <p role="status">{commentStatus}</p>
      </div>
    </main>
  );
}
