_ = require 'underscore'
{ present, presentCollection } = Article = require './model'
{ setUser } = require '../users/routes'
User = require '../users/model.coffee'
Joi = require '../../lib/joi.coffee'

# Coerce like Article.where does (case-insensitive); invalid values stay raw and fail its validation.
bool = (v) -> Joi.validate(v, Joi.boolean()).value


# GET /api/articles
@index = (req, res, next) ->
  unpublished = bool(req.query.published) is false or bool(req.query.scheduled) is true
  if unpublished and not req.query.channel_id
    return res.sendError(401, 'Must pass channel_id to view unpublished articles. Or pass ' +
      'published=true to only view published articles.')

  access = User.hasChannelAccess req.user, req.query.channel_id
  if unpublished and not access
    return res.sendError(401,
      'Must be a member of this channel to view unpublished articles. ' +
      'Pass published=true to only view published articles.')

  Article.where req.query, (err, results) ->
    return next err if err
    res.send presentCollection results

# GET /api/articles/counts
# Published article counts for many artists in one request, as { [artist_id]: count }.
MAX_ARTIST_IDS = 500

@counts = (req, res, next) ->
  artistIds = req.query.artist_ids
  artistIds = [artistIds] if artistIds and not _.isArray(artistIds)
  artistIds or= []
  if artistIds.length > MAX_ARTIST_IDS
    return res.sendError 400, "Cannot request more than #{MAX_ARTIST_IDS} artist_ids."
  input = {
    artist_ids: artistIds
    published: req.query.published isnt 'false'
    in_editorial_feed: req.query.in_editorial_feed is 'true'
    biography: req.query.biography is 'true'
  }
  Article.countsByArtist input, (err, counts) ->
    return next err if err
    res.send counts

# GET /api/articles/:id
@show = (req, res, next) ->
  return res.send present req.article if req.article.published

  if User.hasChannelAccess req.user, (req.article.channel_id or req.article.partner_channel_id)
    res.send present req.article
  else
    res.sendError 404, 'Article not found.'

# POST /api/articles
@create = (req, res, next) ->
  unless User.hasChannelAccess req.user, (req.body.channel_id or req.body.partner_channel_id)
    return res.sendError(401, 'Unauthorized')

  # Never let a client choose which stored article gets overwritten
  data = _.extend { author_id: req.user._id.toString() }, _.omit(req.body, 'id', '_id')
  Article.save data, req.user?.access_token, {}, (err, article) ->
    return next err if err
    res.send present article

# PUT /api/articles/:id
@update = (req, res, next) ->
  # Authorize against the stored article, not the client-supplied channel
  unless User.hasChannelAccess req.user, (req.article.channel_id or req.article.partner_channel_id)
    return res.sendError(401, 'Unauthorized')

  # Moving an article requires access to the target channel too
  for key in ['channel_id', 'partner_channel_id']
    target = req.body[key]
    continue unless target and target.toString() isnt req.article[key]?.toString()
    return res.sendError(401, 'Unauthorized') unless User.hasChannelAccess req.user, target

  # Save() selects the article by body.id, so bind it to the URL article
  body = _.extend {}, req.body, id: req.article._id.toString()
  Article.save body, req.user?.access_token, validation: noDefaults: true , (err, article) ->
    return next err if err
    res.send present article

# DELETE /api/articles/:id
@delete = (req, res, next) ->
  unless User.hasChannelAccess req.user, (req.article.channel_id or req.article.partner_channel_id)
    return res.sendError(401, 'Unauthorized')

  Article.destroy req.article._id, (err) ->
    return next err if err
    res.send present req.article

@restrictFeature = (req, res, next) ->
  if !req.user?.roles?.includes("editorial") and req.body.featured
    res.sendError 401, 'You must have editorial role to feature an article.'
  else
    next()

# Fetch & attach a req.article middleware
@find = (req, res, next) ->
  Article.find (req.params.id or req.query.article_id), (err, article) ->
    return next err if err
    return res.sendError 404, 'Article not found.' unless req.article = article
    if req.article?.published then next() else setUser(req, res, next)

