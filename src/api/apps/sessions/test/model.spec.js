import { where, save, destroy } from "../model"
import { fabricate, empty } from "../../../test/helpers/db"

const db = require("api/lib/db.coffee")

const validSession = () => ({
  timestamp: "2018-02-20T21:13:09.358Z",
  user: { id: "586ff4069c18db5923002ca6", name: "Luc Succes" },
  article: "59fa424574132b001d917253",
  channel: {
    id: "5759e3efb5989e6f98f77993",
    name: "Artsy Editorial",
    type: "editorial",
  },
})

describe("Sessions Model", () => {
  beforeEach(done => {
    empty(() => {
      fabricate("sessions", {}, done)
    })
  })

  it("#where", done => {
    where({}, (_, data) => {
      data.length.should.equal(3)
      data[0].user.id.should.equal("123")
      done()
    })
  })

  it("#save", done => {
    save(
      {
        timestamp: "2018-02-20T21:13:09.358Z",
        user: { id: "586ff4069c18db5923002ca6", name: "Luc Succes" },
        article: "59fa424574132b001d917253",
        channel: {
          id: "5759e3efb5989e6f98f77993",
          name: "Artsy Editorial",
          type: "editorial",
        },
      },
      (_, session) => {
        session.article.should.equal("59fa424574132b001d917253")
        done()
      }
    )
  })

  it("Can #save without username (partners)", done => {
    save(
      {
        timestamp: "2018-02-20T21:13:09.358Z",
        user: { id: "586ff4069c18db5923002ca6" },
        article: "59fa424574132b001d917253",
        channel: {
          id: "5759e3efb5989e6f98f77993",
          name: "Artsy Editorial",
          type: "editorial",
        },
      },
      (_, session) => {
        session.article.should.equal("59fa424574132b001d917253")
        done()
      }
    )
  })

  it("#destroy", done => {
    where({}, (_, data) => {
      data.length.should.equal(3)
      destroy("123456", (_, session) => {
        session._id.should.equal("123456")
        done()
      })
    })
  })

  it("#save stores validated input with defaults as plain strings", done => {
    const input = validSession()
    delete input.user.name
    save(input, (err, session) => {
      db.collection("sessions")
        .findOne({ _id: session._id })
        .then(doc => {
          doc.user.should.eql({ id: "586ff4069c18db5923002ca6", name: "" })
          doc.timestamp.should.equal("2018-02-20T21:13:09.358Z")
          doc.channel.id.should.equal("5759e3efb5989e6f98f77993")
          done(err)
        })
    })
  })

  describe("#save with invalid input", () => {
    const cases = {
      "missing channel": s => delete s.channel,
      "missing channel id": s => delete s.channel.id,
      "missing timestamp": s => delete s.timestamp,
      "missing user id": s => delete s.user.id,
      "missing article": s => delete s.article,
      "unknown key": s => (s.admin = true),
      "bad objectid": s => (s.article = "nope"),
    }

    let fixtureCount
    beforeEach(done => {
      db.collection("sessions")
        .countDocuments({})
        .then(count => {
          fixtureCount = count
          done()
        })
    })

    Object.keys(cases).forEach(name => {
      it(`rejects ${name} once and persists nothing`, done => {
        const input = validSession()
        cases[name](input)
        let calls = 0

        save(input, err => {
          calls++
          err.should.be.an.instanceOf(Error)
          // wait for any (buggy) second callback or write
          setTimeout(() => {
            calls.should.equal(1)
            db.collection("sessions")
              .countDocuments({})
              .then(count => {
                count.should.equal(fixtureCount)

                done()
              })
          }, 100)
        })
      })
    })

    it("rejects a non-string id", done => {
      save({ ...validSession(), id: { $ne: null } }, err => {
        err.should.be.an.instanceOf(Error)
        done()
      })
    })
  })

  it("#destroy rejects a non-string id", done => {
    destroy({ $ne: null }, err => {
      err.should.be.an.instanceOf(Error)
      where({}, (_, data) => {
        data.length.should.equal(3)
        done()
      })
    })
  })
})
