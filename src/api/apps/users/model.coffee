#
# Library of retrieval, persistance, validation, json view, and domain logic
# for the "users" resource.
#

_ = require 'underscore'
async = require 'async'
db = require '../../lib/db'
request = require 'superagent'
async = require 'async'
crypto = require 'crypto'
{ ObjectId } = require 'mongodb-legacy'
{ ARTSY_URL, SALT, API_URL } = process.env
jwtDecode = require 'jwt-decode'

# SALT is the HMAC key for the token hash: refuse to boot without one (an empty key is
# accepted by createHmac but protects nothing).
unless typeof SALT is 'string' and SALT.length > 0
  throw new Error 'SALT must be set to a non-empty string'

#
# Retrieval
#
@find = (id, callback) ->
  db.collection('users').findOne { _id: new ObjectId(id) }, callback

@fromAccessToken = (accessToken, callback) ->
  # Find via access token from DB if they exist
  db.collection('users').findOne { access_token: hashAccessToken(accessToken) }, (err, user) ->
    return callback err if err
    if user
      # Compare the user's partner access from the database vs JWT token to see if it needs a refresh
      savedPartnerIds = user.partner_ids.map((a) => a.toString())
      latestPartnerIds = jwtDecode(accessToken)?.partner_ids or []
      if _.isEqual(savedPartnerIds, latestPartnerIds)
        # Also re-check channel membership in case access was granted since last login
        return db.collection('channels').find({user_ids: new ObjectId(user._id)}).toArray (err, channels) ->
          return callback err if err
          latestChannelIds = _.pluck channels, '_id'
          savedChannelIdsSorted = user.channel_ids.map((a) -> a.toString()).sort()
          latestChannelIdsSorted = latestChannelIds.map((a) -> a.toString()).sort()
          return callback null, user if _.isEqual(savedChannelIdsSorted, latestChannelIdsSorted)
          db.collection('users').updateOne { _id: user._id }, { $set: { channel_ids: latestChannelIds } }, (err) ->
            return callback err if err
            user.channel_ids = latestChannelIds
            callback null, user
    # Otherwise fetch data from Gravity and flatten it into a Positron user
    request
      .get("#{ARTSY_URL}/api/v1/me")
      .set('X-Access-Token': accessToken)
      .end (err, results) ->
        return callback err if err
        user = results.body
        save user, accessToken, callback

#
# Persistance
#
@refresh = (accessToken, callback) ->
  request.get("#{ARTSY_URL}/api/v1/me")
    .set('X-Access-Token': accessToken)
    .end (err, user) ->
      return callback err if err
      save user.body, accessToken, callback

save = (user, accessToken, callback) ->
  db.collection('channels').find({user_ids: new ObjectId(user.id)}).toArray (err, channels) ->
    return callback err if err
    partner_ids = jwtDecode(accessToken)?.partner_ids or []
    user.partner_ids = _.map partner_ids, (id) -> new ObjectId(id)
    user.channel_ids = _.pluck channels, '_id'
    data = {
      name: user.name
      email: user.email
      type: user.type
      access_token: hashAccessToken(accessToken)
      partner_ids: user.partner_ids
      channel_ids: user.channel_ids
    }
    db.collection('users').updateOne { _id: new ObjectId(user.id) }, { $set: data }, { upsert: true }, (err, res) ->
      db.collection('users').findOne {_id: res.upsertedId || new ObjectId(user.id)}, callback
#
# Utility
#
# Must cover the whole token: anything that hashes only a prefix (e.g. bcrypt, which
# stops at 72 bytes) lets a forged token reuse a real user's cache entry (PHIRE-3710).
@hashAccessToken = hashAccessToken = (accessToken) ->
  crypto.createHmac('sha256', SALT).update(accessToken).digest('hex')

@hasChannelAccess = (user, channel_id) ->
  return false unless user

  channel_id = channel_id.toString() if channel_id
  @channels = _.find user.channel_ids, (id) ->
    id.toString() is channel_id

  return true if @channels
  return user.type is 'Admin'

#
# JSON views
#
@present = (data) =>
  _.extend data,
    id: data?._id?.toString()
    _id: undefined
    access_token: undefined
