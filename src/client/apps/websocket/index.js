import { messageTypes } from "./messageTypes"
import { promisify } from "util"
import { destroy, save, where } from "api/apps/sessions/model"

const {
  articlesRequested,
  articleLocked,
  userStartedEditing,
  userStoppedEditing,
  userCurrentlyEditing,
} = messageTypes

const whereAsync = promisify(where)
const saveAsync = promisify(save)
const destroyAsync = promisify(destroy)

export const getSessionsForChannel = (channel, callback) => {
  return whereAsync({}).then(data => {
    const filteredSessions = {}

    for (let session of data) {
      session.id = session._id
      // legacy docs may lack a channel
      if (session.channel && channel.id === session.channel.id) {
        filteredSessions[session.id] = session
      }
    }

    if (callback) {
      callback(filteredSessions)
    }
    return filteredSessions
  })
}

export const onArticlesRequested = ({ io, socket }, { channel }) => {
  console.log("[socket] onArticlesRequested, channel id: ", channel.id)
  const event = articlesRequested

  return getSessionsForChannel(channel).then(sessions => {
    socket.emit(event, {
      type: "EDITED_ARTICLES_RECEIVED",
      payload: sessions,
    })
    return sessions
  })
}

export const onUserStartedEditing = ({ io, socket }, data) => {
  console.log(
    "[socket] onUserStartedEditing, userId: ",
    data.user.id,
    ", article: ",
    data.article
  )
  const { channel, timestamp, user, article } = data
  const { id, name } = user

  return getSessionsForChannel(channel).then(sessions => {
    const currentSession = sessions[article]
    if (currentSession && currentSession.user.id !== id) {
      socket.emit(articleLocked, {
        type: "ARTICLE_LOCKED",
        payload: sessions[article],
      })
      return
    }

    const newSession = {
      id: article,
      timestamp,
      user: {
        id,
        name,
      },
      article,
      channel,
    }

    return saveAsync(newSession).then(() => {
      io.sockets.emit(userStartedEditing, {
        type: data.type,
        payload: newSession,
      })

      return newSession
    })
  })
}

export const onUserCurrentlyEditing = ({ io, socket }, data) => {
  const { article, timestamp } = data
  return getSessionsForChannel(data.channel).then(sessions => {
    if (!sessions[article]) {
      return
    }
    sessions[article].timestamp = timestamp

    return saveAsync(sessions[article]).then(() =>
      io.sockets.emit(articlesRequested, {
        type: "EDITED_ARTICLES_RECEIVED",
        payload: sessions[article],
      })
    )
  })
}

export const onUserStoppedEditing = ({ io, socket }, data) => {
  console.log(
    "[socket] onUserStoppedEditing, userId: ",
    data.user.id,
    ", article: ",
    data.article
  )
  const { article, user } = data

  return getSessionsForChannel(data.channel).then(sessions => {
    const currentSession = sessions[article]

    if (currentSession && currentSession.user.id !== user.id) {
      socket.emit(articleLocked, {
        type: "ARTICLE_LOCKED",
        payload: sessions[article],
      })
      return
    }

    return (currentSession
      ? destroyAsync(currentSession.id)
      : Promise.resolve()
    ).then(() => {
      io.sockets.emit(userStoppedEditing, {
        type: data.type,
        payload: {
          article,
        },
      })
    })
  })
}

// A malformed payload or stored doc must not take the process down
const safely = handler => (...args) => {
  try {
    Promise.resolve(handler(...args)).catch(err =>
      console.error("[socket] handler error:", err)
    )
  } catch (err) {
    console.error("[socket] handler error:", err)
  }
}

function addListenersToSocket({ io, socket }) {
  const on = (type, handler) =>
    socket.on(type, safely(handler.bind(this, { io, socket })))

  on(articlesRequested, onArticlesRequested)
  on(userStartedEditing, onUserStartedEditing)
  on(userStoppedEditing, onUserStoppedEditing)
  on(userCurrentlyEditing, onUserCurrentlyEditing)
}

export const init = io => {
  io.on("connection", socket => addListenersToSocket({ io, socket }))
}
