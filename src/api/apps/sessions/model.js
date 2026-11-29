import Joi from "api/lib/joi.coffee"
import { omit } from "lodash"
import moment from "moment"

const db = require("api/lib/db.coffee")

const INVALID_THRESHOLD = 10 // in minutes

const schema = Joi.object().keys({
  timestamp: Joi.date().required(),
  user: Joi.object()
    .keys({
      id: Joi.string()
        .objectid()
        .required(),
      name: Joi.string().default(""),
    })
    .required(),
  article: Joi.string()
    .objectid()
    .required(),
  channel: Joi.object()
    .keys({
      id: Joi.string()
        .objectid()
        .required(),
      name: Joi.string(),
      type: Joi.string(),
    })
    .required(),
})

const querySchema = {
  q: Joi.string().allow(""),
}

export const where = (input, callback) => {
  Joi.validate(input, querySchema, (err, input) => {
    if (err) {
      return callback(err)
    }

    const timeLimit = moment()
      .subtract(INVALID_THRESHOLD, "minutes")
      .format()

    const cursor = db.collection("sessions").find({
      timestamp: {
        $gte: timeLimit,
      },
    })

    cursor.toArray((err, sessions) => {
      callback(err, sessions)
    })

    // clear out any session that hasn't been updated
    // in more than a given max
    db.collection("sessions").deleteMany({
      timestamp: {
        $lte: timeLimit,
      },
    })
  })
}

export const save = (inputData, callback) => {
  const id = inputData.id

  // ids come straight from websocket payloads, so reject operator objects
  if (id != null && typeof id !== "string") {
    return callback(new Error("Invalid session id"))
  }

  Joi.validate(omit(inputData, "id", "_id"), schema, (err, input) => {
    if (err) {
      return callback(err)
    }

    // Joi casts the date and objectids; store the plain strings we always have
    const doc = JSON.parse(JSON.stringify(input))
    const sessions = db.collection("sessions")
    const find = _id => (err, res) =>
      err
        ? callback(err)
        : sessions.findOne({ _id: _id || res.insertedId }, callback)

    if (id) sessions.updateOne({ _id: id }, { $set: doc }, find(id))
    else sessions.insertOne(doc, find())
  })
}

export const destroy = (id, callback) => {
  if (typeof id !== "string") {
    return callback(new Error("Invalid session id"))
  }

  db.collection("sessions").deleteOne({ _id: id }, err => {
    callback(err, { _id: id })
  })
}

export default { schema, querySchema }
