import type { Pool, QueryResultRow } from "pg";

export interface Post {
  id: number;
  title: string;
  content: string;
  authorId: number;
  authorName: string | null;
  tags: string[];
  createdAt: string;
}

export interface NewPost {
  title: string;
  content: string;
  authorId: number;
  tags: string[];
}

export interface PostUpdate {
  title?: string;
  content?: string;
  tags?: string[];
}

export interface PostComment {
  id: number;
  postId: number;
  userId: number;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface NewUser {
  username: string;
  authorName: string;
  passwordHash: string;
  birthday: string;
  email: string | null;
}

export interface User {
  id: number;
  username: string;
  authorName: string;
}

export interface UserCredentials extends User {
  passwordHash: string;
}

export interface PostStore {
  list(): Promise<Post[]>;
  get(id: number): Promise<Post | null>;
  create(post: NewPost): Promise<Post>;
  update(id: number, authorId: number, post: PostUpdate): Promise<Post | null>;
  delete(id: number, authorId: number): Promise<boolean>;
  listComments(postId: number): Promise<PostComment[]>;
  createComment(postId: number, userId: number, content: string): Promise<PostComment>;
  createUser(user: NewUser): Promise<User>;
  getUserByUsername(username: string): Promise<UserCredentials | null>;
  createSession(tokenHash: string, userId: number, expiresAt: Date): Promise<void>;
  getSessionUser(tokenHash: string): Promise<User | null>;
  deleteSession(tokenHash: string): Promise<void>;
  close(): Promise<void>;
}

interface PostRow extends QueryResultRow {
  id: number;
  title: string;
  content: string;
  authorId: number;
  authorName: string | null;
  tags: string[];
  createdAt: Date | string;
}

interface PostCommentRow extends QueryResultRow {
  id: number;
  postId: number;
  userId: number;
  authorName: string;
  content: string;
  createdAt: Date | string;
}

const postColumns = `
  posts.id,
  posts.title,
  posts.content,
  posts.author_id AS "authorId",
  users.author_name AS "authorName",
  posts.tags,
  posts.created_at AS "createdAt"
`;

function toPost(row: PostRow): Post {
  return {
    ...row,
    createdAt: row.createdAt instanceof Date
      ? row.createdAt.toISOString()
      : row.createdAt,
  };
}

export class PostgresPostStore implements PostStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async list(): Promise<Post[]> {
    const result = await this.pool.query<PostRow>(
      `SELECT ${postColumns}
       FROM posts
       LEFT JOIN users ON users.id = posts.author_id
       ORDER BY posts.created_at DESC, posts.id DESC`,
    );
    return result.rows.map(toPost);
  }

  async get(id: number): Promise<Post | null> {
    const result = await this.pool.query<PostRow>(
      `SELECT ${postColumns}
       FROM posts
       LEFT JOIN users ON users.id = posts.author_id
       WHERE posts.id = $1`,
      [id],
    );
    return result.rows[0] ? toPost(result.rows[0]) : null;
  }

  async create(post: NewPost): Promise<Post> {
    const result = await this.pool.query<{ id: number } & QueryResultRow>(
      `INSERT INTO posts (
        title, 
        content, 
        author_id, 
        tags
      )
      VALUES (
        $1, 
        $2, 
        $3, 
        $4
      )
      RETURNING id`,
      [post.title, post.content, post.authorId, post.tags],
    );
    const inserted = result.rows[0];
    if (!inserted) {
      throw new Error("Post insert did not return a row");
    }
    const postWithAuthor = await this.get(inserted.id);
    if (!postWithAuthor) {
      throw new Error("Created post could not be loaded");
    }
    return postWithAuthor;
  }

  async update(id: number, authorId: number, post: PostUpdate): Promise<Post | null> {
    const result = await this.pool.query<{ id: number } & QueryResultRow>(
      `UPDATE posts
       SET title = COALESCE($2, title),
           content = COALESCE($3, content),
           tags = COALESCE($4, tags)
       WHERE id = $1 AND author_id = $5
       RETURNING id`,
      [id, post.title, post.content, post.tags, authorId],
    );
    const updated = result.rows[0];
    return updated ? this.get(updated.id) : null;
  }

  async delete(id: number, authorId: number): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM posts WHERE id = $1 AND author_id = $2",
      [id, authorId],
    );
    return result.rowCount === 1;
  }

  async listComments(postId: number): Promise<PostComment[]> {
    const result = await this.pool.query<PostCommentRow>(
      `SELECT comments.id,
              comments.post_id AS "postId",
              comments.user_id AS "userId",
              users.author_name AS "authorName",
              comments.content,
              comments.created_at AS "createdAt"
       FROM comments
       JOIN users ON users.id = comments.user_id
       WHERE comments.post_id = $1
       ORDER BY comments.created_at ASC, comments.id ASC`,
      [postId],
    );
    return result.rows.map((row) => ({
      ...row,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    }));
  }

  async createComment(postId: number, userId: number, content: string): Promise<PostComment> {
    const result = await this.pool.query<PostCommentRow>(
      `INSERT INTO comments (post_id, user_id, content)
       VALUES ($1, $2, $3)
       RETURNING id,
                 post_id AS "postId",
                 user_id AS "userId",
                 content,
                 created_at AS "createdAt"`,
      [postId, userId, content],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error("Comment insert did not return a row");
    }

    const created = await this.pool.query<PostCommentRow>(
      `SELECT comments.id,
              comments.post_id AS "postId",
              comments.user_id AS "userId",
              users.author_name AS "authorName",
              comments.content,
              comments.created_at AS "createdAt"
       FROM comments
       JOIN users ON users.id = comments.user_id
       WHERE comments.id = $1`,
      [row.id],
    );
    const createdComment = created.rows[0];
    if (!createdComment) {
      throw new Error("Created comment could not be loaded");
    }

    return {
      ...createdComment,
      createdAt: createdComment.createdAt instanceof Date
        ? createdComment.createdAt.toISOString()
        : createdComment.createdAt,
    };
  }

  async createUser(user: NewUser): Promise<User> {
    const result = await this.pool.query<User & QueryResultRow>(
      `INSERT INTO users (username, author_name, password_hash, birthday, email)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, author_name AS "authorName"`,
      [user.username, user.authorName, user.passwordHash, user.birthday, user.email],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error("User insert did not return a row");
    }
    return row;
  }

  async getUserByUsername(username: string): Promise<UserCredentials | null> {
    const result = await this.pool.query<UserCredentials & QueryResultRow>(
      `SELECT id, username, author_name AS "authorName", password_hash AS "passwordHash"
       FROM users
       WHERE username = $1`,
      [username],
    );
    return result.rows[0] ?? null;
  }

  async createSession(tokenHash: string, userId: number, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, $3)`,
      [tokenHash, userId, expiresAt],
    );
  }

  async getSessionUser(tokenHash: string): Promise<User | null> {
    const result = await this.pool.query<User & QueryResultRow>(
      `SELECT users.id, users.username, users.author_name AS "authorName"
       FROM sessions
       JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = $1 AND sessions.expires_at > NOW()`,
      [tokenHash],
    );
    return result.rows[0] ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
