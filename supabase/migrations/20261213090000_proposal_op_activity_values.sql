-- Adds the two operations activities need to the import path. Split into
-- its own migration, same reasoning as 20261109090050_proposal_op_trip_values.sql:
-- Postgres refuses to let a value ALTER TYPE ... ADD VALUE just added be
-- *used* -- in a CASE branch, a cast, a comparison -- within the same
-- transaction. 20261213090100_proposal_ops_activities.sql's
-- create_proposal_batch and approve_proposal both switch on these
-- values, so it has to run only after this one has committed.
--
-- No delete operation: the import format has none (rejecting a proposal
-- covers "don't do this", and deleting is always done from the screen).
alter type proposal_op add value 'create_activity';
alter type proposal_op add value 'update_activity';
