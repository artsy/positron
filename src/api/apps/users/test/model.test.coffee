_ = require 'underscore'
sinon = require 'sinon'
rewire = require 'rewire'
{ db, fabricate, empty, fixtures } = require '../../../test/helpers/db'
User = rewire '../model'
{ ObjectId } = require 'mongodb-legacy'
gravity = require('@artsy/antigravity').server
gravityFabricate = require('@artsy/antigravity').fabricate
express = require 'express'

app = express()
app.get '/__gravity/api/v1/user/563d08e6275b247014000026', (req, res, next) ->
  user = gravityFabricate 'user', type: 'User', id: '563d08e6275b247014000026'
  res.send user
app.use '/__gravity', gravity

describe 'User', ->

  beforeEach (done) ->
    empty =>
      User.__set__ 'ARTSY_URL', 'http://localhost:5000/__gravity'
      User.__set__ 'jwtDecode', @jwtDecode = sinon.stub().returns({
        partner_ids: ['5086df098523e60002000012']
      })
      fabricate 'channels', { id: '5086df098523e60002000018' }, (err, @channel) =>
        @server = app.listen 5000, ->
          done()

  afterEach (done) ->
    return done() unless @server?
    @server.close -> done()

  describe '#fromAccessToken', ->

    it 'flattens & merges gravity user data into a nicer format', (done) ->
      User.fromAccessToken 'foobar', (err, user) ->
        user.name.should.equal 'Craig Spaeth'
        done()

    it 'gets partner_ids', (done) ->
      User.fromAccessToken 'foobar', (err, user) ->
        user.partner_ids[0].toString().should.equal '5086df098523e60002000012'
        done()

    it 'inserts a non-existing user', (done) ->
      User.fromAccessToken 'foobar', (err, user) ->
        db.collection('users').findOne (err, user) ->
          user.name.should.equal 'Craig Spaeth'
          done()

    it 'finds an existing user', (done) ->
      user = fixtures().users
      db.collection('users').insertOne user, ->
        User.fromAccessToken 'foobar', (err, user) ->
          user.name.should.equal 'Craig Spaeth'
          done()

    it 'returns the user if partner_ids have not changed', (done) ->
      user = _.extend {}, fixtures().users, {
        name: 'Kana Abe'
        partner_ids: ['5086df098523e60002000012']
        access_token: User.hashAccessToken 'foobar'
      }
      db.collection('users').insertOne user, (err, result) ->
        User.fromAccessToken 'foobar', (err, user) ->
          user.name.should.equal 'Kana Abe'
          done()

    it 'does not serve a cached user to a different token sharing the same 72-char prefix', (done) ->
      prefix = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI1OTRkNDUwZmEwOWE2NzU3OTk1NjBkMDIiLCJzYWx'
      prefix.length.should.equal 72
      # Populate the cache through the public path with the "real" token
      User.fromAccessToken prefix + 'real-payload.real-signature', (err) ->
        return done err if err
        # Mark the cached row so we can tell it apart from a Gravity-sourced user
        db.collection('users').updateMany {}, { $set: { name: 'Cached Real User' } }, (err) ->
          return done err if err
          User.fromAccessToken prefix + 'forged-payload.', (err, user) ->
            return done err if err
            user.name.should.equal 'Craig Spaeth'
            done()

    it 'creates a user if there is no user', (done) ->
      User.fromAccessToken 'foobar', (err, user) ->
        user.name.should.equal 'Craig Spaeth'
        done()

    it 'updates a user if partner_ids have changed', (done) ->
      user = _.extend {}, fixtures().users, partner_ids: []
      db.collection('users').insertOne user, ->
        User.fromAccessToken 'foobar', (err, user) ->
          user.partner_ids[0].toString().should.equal '5086df098523e60002000012'
          done()

    it 'syncs channel_ids when channel access is granted after first login', (done) ->
      fabricate 'users', {
        _id: new ObjectId '4d8cd73191a5c50ce200002a'
        channel_ids: []
        partner_ids: ['5086df098523e60002000012']
      }, (err, user) ->
        channel = {
          _id: new ObjectId '5086df098523e60002000099'
          user_ids: [new ObjectId '4d8cd73191a5c50ce200002a']
        }
        db.collection('channels').insertOne channel, ->
          User.fromAccessToken fixtures().users.access_token, (err, user) ->
            user.channel_ids.length.should.equal 1
            user.channel_ids[0].toString().should.equal '5086df098523e60002000099'
            done()

    it 'returns user unchanged when channel_ids are already in sync', (done) ->
      channelId = new ObjectId '5086df098523e60002000099'
      fabricate 'users', {
        _id: new ObjectId '4d8cd73191a5c50ce200002a'
        channel_ids: [channelId]
        partner_ids: ['5086df098523e60002000012']
      }, (err, user) ->
        channel = {
          _id: channelId
          user_ids: [new ObjectId '4d8cd73191a5c50ce200002a']
        }
        db.collection('channels').insertOne channel, ->
          User.fromAccessToken fixtures().users.access_token, (err, user) ->
            user.channel_ids.length.should.equal 1
            user.channel_ids[0].toString().should.equal '5086df098523e60002000099'
            done()

  describe '#present', ->

    it 'converts _id to id', ->
      data = User.present _.extend fixtures().users, _id: 'foo'
      (data._id?).should.not.be.ok
      data.id.should.equal 'foo'

  describe '#refresh', ->

    it 'refreshes the user basic info', (done) ->
      user = _.extend fixtures().users, {name: 'Nah'}
      db.collection('users').insertOne user, ->
        User.refresh 'foobar', (err, user) ->
          user.name.should.equal 'Craig Spaeth'
          User.fromAccessToken 'foobar', (err, user) ->
            user.name.should.equal 'Craig Spaeth'
            done()

    it 'refreshes the user partner access', (done) ->
      user = _.extend fixtures().users, { has_access_token: true, partner_ids: ['123'] }
      db.collection('users').insertOne user, (err, res) ->
        db.collection('users').findOne {_id: res.insertedId}, (err, user) ->
          user.partner_ids.length.should.equal 1
          user.partner_ids[0].should.equal '123'
          User.refresh 'foobar', (err, user) ->
            user.partner_ids[0].toString().should.equal '5086df098523e60002000012'
            User.fromAccessToken 'foobar', (err, user) ->
              user.partner_ids[0].toString().should.equal '5086df098523e60002000012'
              done()

    it 'refreshes the user channel access', (done) ->
      user = _.extend fixtures().users, { has_access_token: true, channel_ids: ['123'] }
      db.collection('users').insertOne user, (err, res) ->
        db.collection('users').findOne {_id: res.insertedId}, (err, user) ->
          user.channel_ids.length.should.equal 1
          User.refresh 'foobar', (err, user) ->
            user.channel_ids.length.should.equal 0
            User.fromAccessToken 'foobar', (err, user) ->
              user.channel_ids.length.should.equal 0
              done()

  describe '#hasChannelAccess', ->

    it 'returns true for a channel member', (done) ->
      user = _.extend fixtures().users, { channel_ids: [ new ObjectId '5086df098523e60002000018' ] }
      channel = _.extend fixtures().channels, { _id: new ObjectId('5086df098523e60002000018') }
      db.collection('channels').insertOne channel , (err, channel) ->
        User.hasChannelAccess(user, '5086df098523e60002000018').should.be.true()
        done()

    it 'returns false for a user who only has partner access via Gravity (not a channel member, not an admin)', (done) ->
      user = _.extend fixtures().users, { channel_ids: [], partner_ids: [ '5086df098523e60002000012' ], type: 'User' }
      User.hasChannelAccess(user, '5086df098523e60002000012').should.be.false()
      done()

    it 'returns true for a non-partner or non-channel member but admin on a partner channel', (done) ->
      user = _.extend fixtures().users, { channel_ids: [], partner_ids: [] }
      User.hasChannelAccess(user, '5086df098523e60002000012').should.be.true()
      done()

    it 'returns true for a non-partner or non-channel member but admin when no channel_id', (done) ->
      user = _.extend fixtures().users, { channel_ids: [], partner_ids: [], type: 'Admin' }
      User.hasChannelAccess(user).should.be.true()
      done()

    it 'returns false for a non-partner or non-channel member', (done) ->
      user = _.extend fixtures().users, { channel_ids: [], partner_ids: [], type: 'User' }
      User.hasChannelAccess(user, '5086df098523e60002000012').should.be.false()
      done()

