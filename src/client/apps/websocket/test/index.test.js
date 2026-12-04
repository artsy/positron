import {
  getSessionsForChannel,
  onArticlesRequested,
  onUserCurrentlyEditing,
  onUserStartedEditing,
  onUserStoppedEditing,
} from "../index"
import { destroy, save, where } from "api/apps/sessions/model"

jest.mock("api/apps/sessions/model", () => ({
  where: jest.fn(),
  save: jest.fn(),
  destroy: jest.fn(),
}))

const stored = () => [
  {
    _id: "123456",
    timestamp: "2018-01-30T23:12:20.973Z",
    user: { id: "123", name: "John Doe" },
    article: "123456",
    channel: { id: "1", name: "Artsy Editorial", type: "editorial" },
  },
  {
    _id: "246810",
    timestamp: "2018-01-30T23:12:20.973Z",
    user: { id: "124", name: "Ellen Poe" },
    article: "246810",
    channel: { id: "2", name: "Other Editors", type: "editorial" },
  },
]

describe("WebSocket Server", () => {
  let io
  let socket
  let data

  beforeEach(() => {
    io = { sockets: { emit: jest.fn() } }
    socket = { emit: jest.fn() }
    where.mockImplementation((_query, cb) => cb(null, stored()))
    save.mockImplementation((_input, cb) => cb(null, {}))
    destroy.mockImplementation((id, cb) => cb(null, { _id: id }))
  })

  afterEach(() => jest.clearAllMocks())

  it("should return a filtered list by channels", () => {
    return getSessionsForChannel({ id: "2" }).then(sessions => {
      return expect(sessions).toEqual({
        "246810": { ...stored()[1], id: "246810" },
      })
    })
  })

  it("skips stored sessions that have no channel", () => {
    where.mockImplementation((_query, cb) =>
      cb(null, [...stored(), { _id: "999", user: { id: "1" }, article: "999" }])
    )
    return getSessionsForChannel({ id: "2" }).then(sessions => {
      expect(Object.keys(sessions)).toEqual(["246810"])
    })
  })

  it("sends articles in session when requested by client", () => {
    const eventType = "EDITED_ARTICLES_RECEIVED"
    data = getEditingEvent(eventType)
    return onArticlesRequested({ io, socket }, { channel: data.channel }).then(
      sessions => {
        expect(socket.emit.mock.calls.length).toBe(1)
        expect(socket.emit.mock.calls[0][0]).toBe("articlesRequested")
        return expect(socket.emit.mock.calls[0][1]).toEqual({
          type: eventType,
          payload: sessions,
        })
      }
    )
  })

  it("does not broadcast an update for #userCurrentlyEditing if the session is invalid", () => {
    return onUserCurrentlyEditing(
      { io, socket },
      {
        timestamp: new Date().toISOString(),
        article: "-1",
        channel: { id: "1" },
      }
    ).then(() => {
      expect(io.sockets.emit.mock.calls.length).toBe(0)
      return expect(save).not.toHaveBeenCalled()
    })
  })

  it("saves and broadcasts a message when a user starts editing", () => {
    const eventType = "START_EDITING_ARTICLE"
    data = getEditingEvent(eventType)
    return onUserStartedEditing({ io, socket }, data).then(session => {
      expect(save.mock.calls[0][0]).toEqual(session)
      expect(io.sockets.emit.mock.calls.length).toBe(1)
      expect(io.sockets.emit.mock.calls[0][0]).toBe("userStartedEditing")
      return expect(io.sockets.emit.mock.calls[0][1]).toEqual({
        type: eventType,
        payload: session,
      })
    })
  })

  it("does not broadcast when the session fails validation", () => {
    save.mockImplementation((_input, cb) => cb(new Error("invalid")))
    return onUserStartedEditing({ io, socket }, getEditingEvent("X")).then(
      () => {
        throw new Error("should have rejected")
      },
      err => {
        expect(err.message).toBe("invalid")
        return expect(io.sockets.emit).not.toHaveBeenCalled()
      }
    )
  })

  it("broadcasts a message to clients when a user stops editing", () => {
    const eventType = "STOP_EDITING_ARTICLE"
    data = getEditingEvent(eventType)

    return onUserStoppedEditing({ io, socket }, data).then(() => {
      expect(destroy.mock.calls[0][0]).toBe("123456")
      expect(io.sockets.emit.mock.calls.length).toBe(1)
      expect(io.sockets.emit.mock.calls[0][0]).toBe("userStoppedEditing")
      return expect(io.sockets.emit.mock.calls[0][1]).toEqual({
        type: eventType,
        payload: { article: data.article },
      })
    })
  })

  it("broadcasts a message when a user is currently editing", () => {
    data = getEditingEvent("CURRENTLY_EDITING_ARTICLE")
    return onUserCurrentlyEditing({ io, socket }, data).then(() => {
      expect(save.mock.calls[0][0].timestamp).toBe(data.timestamp)
      expect(io.sockets.emit.mock.calls[0][0]).toBe("articlesRequested")
      return expect(io.sockets.emit.mock.calls[0][1].type).toBe(
        "EDITED_ARTICLES_RECEIVED"
      )
    })
  })

  it("does not reject when a stored session lacks a channel", () => {
    where.mockImplementation((_query, cb) =>
      cb(null, [{ _id: "999", user: { id: "1" }, article: "999" }])
    )
    data = getEditingEvent("START_EDITING_ARTICLE")
    return Promise.all([
      onArticlesRequested({ io, socket }, { channel: data.channel }),
      onUserStartedEditing({ io, socket }, data),
      onUserCurrentlyEditing({ io, socket }, data),
      onUserStoppedEditing({ io, socket }, data),
    ])
  })
})

const getEditingEvent = type => ({
  timestamp: "2018-01-30T23:12:20.973Z",
  user: {
    name: "John Doe",
    email: "joe@artsymail.com",
    id: "123",
    current_channel: { id: "1", name: "Artsy Editorial", type: "editorial" },
  },
  article: "123456",
  type,
  channel: { id: "1", name: "Artsy Editorial", type: "editorial" },
})
