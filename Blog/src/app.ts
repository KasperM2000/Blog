import { readFile } from "node:fs/promises";
import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import type { NewPost, PostStore, PostUpdate, User } from "./post-store.ts";

interface CreatePostBody extends Omit<NewPost, "authorId" | "tags"> {
  tags?: string[];
}

interface CreateUserBody {
  username: string;
  authorName: string;
  password: string;
  birthday: string;
  email?: string;
}

function isValidBirthday(birthday: string): boolean {
  const parsed = new Date(`${birthday}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.getUTCFullYear() > 0 &&
    parsed.toISOString().slice(0, 10) === birthday &&
    birthday <= new Date().toISOString().slice(0, 10);
}

function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(`scrypt:${salt.toString("base64url")}:${derivedKey.toString("base64url")}`);
    });
  });
}

function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  const [algorithm, saltText, hashText] = passwordHash.split(":");
  if (algorithm !== "scrypt" || !saltText || !hashText) {
    throw new Error("Stored password hash has an unsupported format");
  }

  const salt = Buffer.from(saltText, "base64url");
  const expectedHash = Buffer.from(hashText, "base64url");
  if (salt.length !== 16 || expectedHash.length !== 64) {
    throw new Error("Stored password hash has invalid parameters");
  }

  return new Promise((resolve, reject) => {
    scrypt(password, salt, expectedHash.length, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(timingSafeEqual(derivedKey, expectedHash));
    });
  });
}

const sessionCookieName = "blog_session";
const sessionMaxAgeSeconds = 7 * 24 * 60 * 60;

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function readSessionToken(cookieHeader: string | undefined): string | null {
  const cookie = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookieName}=`));
  const token = cookie?.slice(sessionCookieName.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function sessionCookie(token: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${sessionCookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

export async function buildApp(postStore: PostStore): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });
  await app.register(rateLimit, { global: false });

  async function getAuthenticatedUser(cookieHeader: string | undefined): Promise<User | null> {
    const token = readSessionToken(cookieHeader);
    return token ? postStore.getSessionUser(hashSessionToken(token)) : null;
  }

  app.addHook("onClose", async () => {
    await postStore.close();
  });

  app.get("/", async (_request, reply) => {
    const html = await readFile(new URL("../pages/index.html", import.meta.url));
    return reply.type("text/html").send(html);
  });

  app.get("/login", async (_request, reply) => {
    const html = await readFile(new URL("../pages/login.html", import.meta.url));
    return reply.type("text/html").send(html);
  });

  app.get("/create-user", async (_request, reply) => {
    const html = await readFile(new URL("../pages/create-user.html", import.meta.url));
    return reply.type("text/html").send(html);
  });

  app.get("/images/Gemini_Generated_Image_9ss4jg9ss4jg9ss4.jpg", async (_request, reply) => {
    const image = await readFile(
      new URL("../public/images/Gemini_Generated_Image_9ss4jg9ss4jg9ss4.jpg", import.meta.url),
    );
    return reply.type("image/jpeg").send(image);
  });

  app.post<{ Body: CreateUserBody }>("/api/v1/users", {
    config: {
      rateLimit: {
        max: 5,
        timeWindow: "1 hour",
        groupId: "registration",
      },
    },
  }, async (request, reply) => {
    const body = request.body;
    const normalizedUsername = typeof body?.username === "string"
      ? body.username.trim().toLowerCase()
      : "";
    const authorName = typeof body?.authorName === "string" ? body.authorName.trim() : "";
    const password = body?.password;
    const birthday = body?.birthday;
    const email = typeof body?.email === "string" ? body.email.trim() : "";

    if (!/^[a-z0-9_]{3,32}$/.test(normalizedUsername)) {
      return reply.status(400).send({
        error: "Username must be 3-32 characters using letters, numbers, or underscores",
      });
    }
    if (!authorName || Array.from(authorName).length > 80) {
      return reply.status(400).send({ error: "Author name must be between 1 and 80 characters" });
    }
    if (typeof password !== "string" || Array.from(password).length < 12 || Array.from(password).length > 128) {
      return reply.status(400).send({ error: "Password must be between 12 and 128 characters" });
    }
    if (
      typeof birthday !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(birthday) ||
      !isValidBirthday(birthday)
    ) {
      return reply.status(400).send({ error: "Enter a valid birthday that is not in the future" });
    }
    if (email && (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )) {
      return reply.status(400).send({ error: "Enter a valid email address or leave it blank" });
    }

    const passwordHash = await hashPassword(password);
    try {
      const user = await postStore.createUser({
        username: normalizedUsername,
        authorName,
        passwordHash,
        birthday,
        email: email || null,
      });
      return reply.status(201).send(user);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        return reply.status(409).send({ error: "That username is already taken" });
      }
      throw error;
    }
  });

  app.post<{ Body: CreateUserBody }>("/api/v1/auth/login", {
    config: {
      rateLimit: {
        max: 5,
        timeWindow: "15 minutes",
        groupId: "login",
      },
    },
  }, async (request, reply) => {
    const body = request.body;
    const normalizedUsername = typeof body?.username === "string"
      ? body.username.trim().toLowerCase()
      : "";
    const password = body?.password;
    if (
      !/^[a-z0-9_]{3,32}$/.test(normalizedUsername) ||
      typeof password !== "string" ||
      Array.from(password).length < 12 ||
      Array.from(password).length > 128
    ) {
      return reply.status(401).send({ error: "Invalid username or password" });
    }

    const user = await postStore.getUserByUsername(normalizedUsername);
    const passwordMatches = user
      ? await verifyPassword(password, user.passwordHash)
      : (await hashPassword(password), false);
    if (!user || !passwordMatches) {
      return reply.status(401).send({ error: "Invalid username or password" });
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + sessionMaxAgeSeconds * 1000);
    await postStore.createSession(hashSessionToken(token), user.id, expiresAt);
    return reply
      .header("set-cookie", sessionCookie(token, sessionMaxAgeSeconds))
      .status(200)
      .send({ id: user.id, username: user.username });
  });

  app.get("/api/v1/auth/me", async (request, reply) => {
    const user = await getAuthenticatedUser(request.headers.cookie);
    if (!user) {
      return reply.status(401).send({ error: "Not signed in" });
    }
    return reply.status(200).send(user);
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const token = readSessionToken(request.headers.cookie);
    if (token) {
      await postStore.deleteSession(hashSessionToken(token));
    }
    return reply
      .header("set-cookie", sessionCookie("", 0))
      .status(204)
      .send();
  });

  // 1. Hent alle posts (GET /api/v1/posts)
  app.get("/api/v1/posts", async (_request, reply) => {
    return reply.status(200).send(await postStore.list());
  });

  // 2. Hent specifik post ud fra ID (GET /api/v1/posts/:id)
  app.get<{ Params: { id: string } }>("/api/v1/posts/:id", async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return reply.status(400).send({ error: "Post ID must be a positive integer" });
    }

    const post = await postStore.get(id);

    if (!post) {
      return reply.status(404).send({ error: "Post ikke fundet" });
    }
    return reply.status(200).send(post);
  });

  app.get<{ Params: { id: string } }>("/api/v1/posts/:id/comments", async (request, reply) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return reply.status(400).send({ error: "Post ID must be a positive integer" });
    }
    if (!await postStore.get(id)) {
      return reply.status(404).send({ error: "Post not found" });
    }
    return reply.status(200).send(await postStore.listComments(id));
  });

  app.post<{ Params: { id: string }; Body: { content?: string } }>(
    "/api/v1/posts/:id/comments",
    async (request, reply) => {
      const user = await getAuthenticatedUser(request.headers.cookie);
      if (!user) {
        return reply.status(401).send({ error: "Sign in to comment" });
      }

      const id = Number(request.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return reply.status(400).send({ error: "Post ID must be a positive integer" });
      }
      if (!await postStore.get(id)) {
        return reply.status(404).send({ error: "Post not found" });
      }

      const content = request.body?.content;
      if (typeof content !== "string" || !content.trim() || content.trim().length > 2000) {
        return reply.status(400).send({ error: "Comment must be between 1 and 2000 characters" });
      }

      const comment = await postStore.createComment(id, user.id, content.trim());
      return reply.status(201).send(comment);
    },
  );

  // 3. Opret ny post (POST /api/v1/posts)
  app.post<{ Body: CreatePostBody }>("/api/v1/posts", async (request, reply) => {
    const user = await getAuthenticatedUser(request.headers.cookie);
    if (!user) {
      return reply.status(401).send({ error: "Sign in to create posts" });
    }
    const { title, content, tags = [] } = request.body;

    if (
      typeof title !== "string" || !title.trim() ||
      typeof content !== "string" || !content.trim() ||
      !Array.isArray(tags) ||
      !tags.every((tag) => typeof tag === "string" && tag.trim().length > 0)
    ) {
      return reply.status(400).send({ error: "title, content og authorId er påkrævet" });
    }

    const newPost = await postStore.create({
      title,
      content,
      authorId: user.id,
      tags: [...new Set(tags.map((tag) => tag.trim()))],
    });
    return reply.status(201).send(newPost);
  });

  // 4. Rediger post (PUT /api/v1/posts/:id)
  app.put<{ Params: { id: string }; Body: PostUpdate }>("/api/v1/posts/:id", async (request, reply) => {
    const user = await getAuthenticatedUser(request.headers.cookie);
    if (!user) {
      return reply.status(401).send({ error: "Sign in to edit posts" });
    }
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return reply.status(400).send({ error: "Post ID must be a positive integer" });
    }

    const { title, content, tags } = request.body;
    if (
      (title !== undefined && (typeof title !== "string" || !title.trim())) ||
      (content !== undefined && (typeof content !== "string" || !content.trim())) ||
      (tags !== undefined &&
        (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string" && tag.trim().length > 0)))
    ) {
      return reply.status(400).send({ error: "Invalid post fields" });
    }

    const updatedPost = await postStore.update(id, user.id, {
      ...request.body,
      ...(tags !== undefined && { tags: [...new Set(tags.map((tag) => tag.trim()))] }),
    });
    if (!updatedPost) {
      return reply.status(404).send({ error: "Post ikke fundet" });
    }

    return reply.status(200).send(updatedPost);
  });

  // 5. Slet post (DELETE /api/v1/posts/:id)
  app.delete<{ Params: { id: string } }>("/api/v1/posts/:id", async (request, reply) => {
    const user = await getAuthenticatedUser(request.headers.cookie);
    if (!user) {
      return reply.status(401).send({ error: "Sign in to delete posts" });
    }
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return reply.status(400).send({ error: "Post ID must be a positive integer" });
    }

    const deleted = await postStore.delete(id, user.id);
    if (!deleted) {
      return reply.status(404).send({ error: "Post ikke fundet" });
    }

    return reply.status(204).send();
  });

  return app;
}
