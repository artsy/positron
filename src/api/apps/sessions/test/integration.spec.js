import { fabricate, empty } from "../../../test/helpers/db"
import { startServer, closeServer, url } from "../../../test/helpers/server"
import request from "superagent"

// Sessions are only reachable through the server-side websocket handlers.
describe("sessions endpoints", () => {
  beforeEach(function(done) {
    empty(() => {
      fabricate("users", {}, () => startServer(done))
    })
  })

  afterEach(function(done) {
    closeServer(done)
  })

  const expect404 = (method, path, done) =>
    request[method](url(path)).end((err, res) => {
      res.status.should.equal(404)
      done()
    })

  it("does not serve GET /sessions", done =>
    fabricate("sessions", {}, () => expect404("get", "/sessions", done)))

  it("does not serve POST /sessions", done =>
    expect404("post", "/sessions", done))

  it("does not serve PUT /sessions/:id", done =>
    expect404("put", "/sessions/123456", done))

  it("does not delete via DELETE /sessions/:id", done =>
    fabricate("sessions", {}, () =>
      request.del(url("/sessions/123456")).end((err, res) => {
        res.status.should.equal(404)
        done()
      })
    ))
})
