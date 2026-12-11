import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.ts";
import type { Post, PostStore, User, UserCredentials } from "../src/post-store.ts";

function createTestStore(): PostStore {
  const post: Post = {
    id: 1,
    title: "Mit første blogindlæg",
    content: "Velkommen til min blog!",
    authorId: 1,
    authorName: "Test Author",
    tags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const users: UserCredentials[] = [];
  const sessions = new Map<string, { user: User; expiresAt: Date }>();
  const comments: Array<{
    id: number;
    postId: number;
    userId: number;
    authorName: string;
    content: string;
    createdAt: string;
  }> = [];

  return {
    async list() {
      return [post];
    },
    async get(id) {
      return id === post.id ? post : null;
    },
    async create(newPost) {
      return {
        ...newPost,
        id: 2,
        authorName: "Test Author",
        createdAt: "2026-01-02T00:00:00.000Z",
      };
    },
    async update(id, authorId, update) {
      return id === post.id && authorId === post.authorId ? { ...post, ...update } : null;
    },
    async delete(id, authorId) {
      return id === post.id && authorId === post.authorId;
    },
    async listComments(postId) {
      return comments.filter((comment) => comment.postId === postId);
    },
    async createComment(postId, userId, content) {
      const user = users.find((savedUser) => savedUser.id === userId);
      if (!user) {
        throw new Error("User does not exist");
      }
      const comment = {
        id: comments.length + 1,
        postId,
        userId,
        authorName: user.authorName,
        content,
        createdAt: "2026-01-03T00:00:00.000Z",
      };
      comments.push(comment);
      return comment;
    },
    async createUser(user) {
      const createdUser = {
        id: users.length + 1,
        username: user.username,
        authorName: user.authorName,
      };
      users.push({
        ...createdUser,
        passwordHash: user.passwordHash,
      });
      return createdUser;
    },
    async getUserByUsername(username) {
      return users.find((user) => user.username === username) ?? null;
    },
    async createSession(tokenHash, userId, expiresAt) {
      const user = users.find((savedUser) => savedUser.id === userId);
      if (!user) {
        throw new Error("User does not exist");
      }
      sessions.set(tokenHash, { user, expiresAt });
    },
    async getSessionUser(tokenHash) {
      const session = sessions.get(tokenHash);
      return session && session.expiresAt > new Date() ? session.user : null;
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async close() {},
  };
}

async function createUserAndLogin(app: Awaited<ReturnType<typeof buildApp>>): Promise<string> {
  const credentials = {
    username: "test_user",
    authorName: "Test Author",
    password: "a-secure-test-password",
    birthday: "1990-05-21",
  };
  const registration = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: credentials,
  });
  assert.equal(registration.statusCode, 201);

  const login = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { username: credentials.username, password: credentials.password },
  });
  assert.equal(login.statusCode, 200);
  const cookie = login.headers["set-cookie"];
  assert.ok(cookie);
  const cookieValue = Array.isArray(cookie) ? cookie[0] : cookie;
  assert.ok(cookieValue);
  return cookieValue.split(";")[0]!;
}

test("GET / serves the blog page", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/",
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"] ?? "", /text\/html/);
  assert.match(response.body, /fetch\("\/api\/v1\/posts"\)/);
  assert.match(response.body, /editButton\.textContent = "Edit"/);
  assert.match(response.body, /method: isEditing \? "PUT" : "POST"/);
  assert.match(response.body, /\/api\/v1\/auth\/me/);
  assert.match(response.body, /post\.authorName \?\? "Unknown author"/);
  assert.match(response.body, /Signed in as \$\{currentUser\.authorName\}/);
  assert.match(response.body, /timeStyle: "short"/);
  assert.match(response.body, /item\.append\(date\)/);
  assert.match(response.body, /<h1>My Blog<\/h1>[\s\S]*id="signed-out-prompt"/);
  assert.match(response.body, /Log in to create or manage posts\./);
  assert.match(response.body, /href="\/login">Log in<\/a>/);
  assert.match(response.body, /href="\/create-user">Create user<\/a>/);
});

test("GET /login serves the login page", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/login",
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"] ?? "", /text\/html/);
  assert.match(response.body, /<title>Login<\/title>/);
  assert.match(response.body, /If you don't have an account, create a new one/);
  assert.match(response.body, /href="\/create-user">here<\/a>/);
  assert.match(response.body, /\/api\/v1\/auth\/login/);
});

test("GET /create-user serves the account creation page", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/create-user" });

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Create user<\/title>/);
  assert.match(response.body, /name="authorName"/);
  assert.match(response.body, /Your username is used to log in\./);
  assert.match(response.body, /This name will be shown on posts you write\./);
  assert.match(response.body, /name="birthday"/);
  assert.match(response.body, /type="email" name="email"/);
  assert.match(response.body, /\/api\/v1\/users/);
  assert.match(response.body, /window\.location\.assign\("\/login"\)/);
});

test("POST /api/v1/users creates a user without returning the password hash", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "New_User",
      authorName: "New Author",
      password: "a-secure-test-password",
      birthday: "1990-05-21",
    },
  });

  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.json(), { id: 1, username: "new_user", authorName: "New Author" });
  assert.equal("passwordHash" in response.json(), false);
});

test("POST /api/v1/users accepts an optional email address", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "new_user",
      authorName: "New Author",
      password: "a-secure-test-password",
      birthday: "1990-05-21",
      email: "",
    },
  });

  assert.equal(response.statusCode, 201);
});

test("POST /api/v1/users rejects invalid birthdays", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "valid_user",
      authorName: "Valid Author",
      password: "a-secure-test-password",
      birthday: "2020-02-31",
    },
  });

  assert.equal(response.statusCode, 400);
});

test("POST /api/v1/users rejects short passwords", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "valid_user",
      authorName: "Valid Author",
      password: "short",
      birthday: "1990-05-21",
    },
  });

  assert.equal(response.statusCode, 400);
});

test("POST /api/v1/users requires an author name", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "valid_user",
      password: "a-secure-test-password",
      birthday: "1990-05-21",
    },
  });

  assert.equal(response.statusCode, 400);
});

test("registration and login endpoints rate limit requests by IP", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const registration = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      payload: { username: "invalid username", authorName: "Test Author", password: "a-secure-test-password", birthday: "1990-05-21" },
    });
    assert.equal(registration.statusCode, 400);

    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { username: "invalid username", password: "a-secure-test-password" },
    });
    assert.equal(login.statusCode, 401);
  }

  const limitedRegistration = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "invalid username",
      authorName: "Test Author",
      password: "a-secure-test-password",
      birthday: "1990-05-21",
    },
  });
  assert.equal(limitedRegistration.statusCode, 429);
  assert.ok(limitedRegistration.headers["retry-after"]);

  const limitedLogin = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { username: "invalid username", password: "a-secure-test-password" },
  });
  assert.equal(limitedLogin.statusCode, 429);
  assert.ok(limitedLogin.headers["retry-after"]);
});

test("login creates a session and logout invalidates it", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const cookie = await createUserAndLogin(app);
  const currentUser = await app.inject({
    method: "GET",
    url: "/api/v1/auth/me",
    headers: { cookie },
  });
  assert.equal(currentUser.statusCode, 200);
  assert.equal(currentUser.json().username, "test_user");
  assert.equal(currentUser.json().authorName, "Test Author");

  const logout = await app.inject({
    method: "POST",
    url: "/api/v1/auth/logout",
    headers: { cookie },
  });
  assert.equal(logout.statusCode, 204);

  const afterLogout = await app.inject({
    method: "GET",
    url: "/api/v1/auth/me",
    headers: { cookie },
  });
  assert.equal(afterLogout.statusCode, 401);
});

test("login rejects incorrect passwords", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const registration = await app.inject({
    method: "POST",
    url: "/api/v1/users",
    payload: {
      username: "test_user",
      authorName: "Test Author",
      password: "a-secure-test-password",
      birthday: "1990-05-21",
    },
  });
  assert.equal(registration.statusCode, 201);

  const login = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { username: "test_user", password: "a-different-password" },
  });
  assert.equal(login.statusCode, 401);
});

test("GET /images/... serves the login logo", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/images/Gemini_Generated_Image_9ss4jg9ss4jg9ss4.jpg",
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"] ?? "", /image\/jpeg/);
  assert.ok(response.rawPayload.length > 0);
});

test("GET /api/v1/posts returns the seeded posts", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/api/v1/posts",
  });

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"] ?? "", /application\/json/);
  const posts = response.json();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].id, 1);
  assert.equal(posts[0].title, "Mit første blogindlæg");
  assert.equal(posts[0].authorName, "Test Author");
  assert.deepEqual(posts[0].tags, []);
});

test("comments can be read publicly and are created only by signed-in users", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const unauthenticated = await app.inject({
    method: "POST",
    url: "/api/v1/posts/1/comments",
    payload: { content: "A useful comment" },
  });
  assert.equal(unauthenticated.statusCode, 401);

  const cookie = await createUserAndLogin(app);
  const created = await app.inject({
    method: "POST",
    url: "/api/v1/posts/1/comments",
    headers: { cookie },
    payload: { content: "  A useful comment  " },
  });
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.json(), {
    id: 1,
    postId: 1,
    userId: 1,
    authorName: "Test Author",
    content: "A useful comment",
    createdAt: "2026-01-03T00:00:00.000Z",
  });

  const listed = await app.inject({
    method: "GET",
    url: "/api/v1/posts/1/comments",
  });
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(listed.json(), [created.json()]);
});

test("comments reject missing posts and invalid content", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());
  const cookie = await createUserAndLogin(app);

  const missingPost = await app.inject({
    method: "POST",
    url: "/api/v1/posts/999/comments",
    headers: { cookie },
    payload: { content: "A comment" },
  });
  assert.equal(missingPost.statusCode, 404);

  const blankComment = await app.inject({
    method: "POST",
    url: "/api/v1/posts/1/comments",
    headers: { cookie },
    payload: { content: "   " },
  });
  assert.equal(blankComment.statusCode, 400);
});

test("POST /api/v1/posts requires login and saves the supplied tags", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const payload = {
    title: "Kedeligt opslag",
    content: "Indhold",
    tags: ["kedeligt"],
  };
  const unauthenticated = await app.inject({
    method: "POST",
    url: "/api/v1/posts",
    payload,
  });
  assert.equal(unauthenticated.statusCode, 401);

  const cookie = await createUserAndLogin(app);
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/posts",
    headers: { cookie },
    payload,
  });

  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.json().tags, ["kedeligt"]);
  assert.equal(response.json().authorId, 1);
});

test("PUT /api/v1/posts/:id requires login and updates a post", async (t) => {
  const app = await buildApp(createTestStore());
  t.after(() => app.close());

  const cookie = await createUserAndLogin(app);
  const response = await app.inject({
    method: "PUT",
    url: "/api/v1/posts/1",
    headers: { cookie },
    payload: {
      title: "Opdateret titel",
      content: "Opdateret indhold",
      tags: ["kedeligt"],
    },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().title, "Opdateret titel");
  assert.deepEqual(response.json().tags, ["kedeligt"]);
});
