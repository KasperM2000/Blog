import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
test("GET /api/v1/posts returns an empty list", async (t) => {
    const app = buildApp();
    t.after(() => app.close());
    const response = await app.inject({
        method: "GET",
        url: "/api/v1/posts",
    });
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["content-type"] ?? "", /application\/json/);
    assert.deepEqual(response.json(), []);
});
//# sourceMappingURL=posts.test.js.map