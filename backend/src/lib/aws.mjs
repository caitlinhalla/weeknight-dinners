// AWS access: DynamoDB items for each user, secrets from Parameter Store.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand, QueryCommand, BatchWriteCommand } from "@aws-sdk/lib-dynamodb";
import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const ssm = new SSMClient({});
const TABLE = process.env.TABLE;
export const userKey = (sub) => "USER#" + sub;

const cache = new Map();
/** Read a SecureString once per container, e.g. secret("anthropic-key"). */
export async function secret(name) {
  if (!cache.has(name)) {
    const r = await ssm.send(new GetParameterCommand({ Name: `${process.env.PARAM_PREFIX}/${name}`, WithDecryption: true }));
    cache.set(name, r.Parameter.Value);
  }
  return cache.get(name);
}

export async function getItem(pk, sk) {
  const r = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }));
  return r.Item || null;
}

export const putItem = (item) => ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
export const deleteItem = (pk, sk) => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk, sk } }));

/** Every item under one partition key (paged). */
export async function queryAll(pk) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const r = await ddb.send(new QueryCommand({ TableName: TABLE, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": pk }, ExclusiveStartKey }));
    items.push(...(r.Items || []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

/** Delete many items by key, 25 at a time (DynamoDB's batch limit), retrying any it hands back. */
export async function deleteMany(keys) {
  for (let i = 0; i < keys.length; i += 25) {
    let RequestItems = { [TABLE]: keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } })) };
    for (let tries = 0; RequestItems[TABLE]?.length; tries++) {
      if (tries === 5) throw new Error("couldn't delete every item");
      if (tries) await new Promise((r) => setTimeout(r, 200 * 2 ** tries));
      const r = await ddb.send(new BatchWriteCommand({ RequestItems }));
      RequestItems = r.UnprocessedItems || {};
    }
  }
}

/** Set fields on an item (creating it), optionally under a condition with its own names and values. */
export async function setFields(pk, sk, fields, { condition, names = {}, values = {} } = {}) {
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  return ddb.send(new UpdateCommand({
    TableName: TABLE,
    Key: { pk, sk },
    UpdateExpression: "SET " + keys.map((_, i) => `#f${i} = :v${i}`).join(", "),
    ConditionExpression: condition,
    ExpressionAttributeNames: { ...Object.fromEntries(keys.map((k, i) => ["#f" + i, k])), ...names },
    ExpressionAttributeValues: { ...Object.fromEntries(keys.map((k, i) => [":v" + i, fields[k]])), ...values },
  }));
}

/** Start the free trial once; a second call leaves the first start time alone. */
export async function startTrial(sub, now) {
  await setFields(userKey(sub), "BILLING", { trialStartedAt: now }, {
    condition: "attribute_not_exists(#t)", names: { "#t": "trialStartedAt" },
  }).catch((e) => { if (e.name !== "ConditionalCheckFailedException") throw e; });
}

/** Count one plan against this week's cap. Throws ConditionalCheckFailedException when full. */
export async function reserveUsage(sub, week, limit, ttl) {
  const r = await ddb.send(new UpdateCommand({
    TableName: TABLE,
    Key: { pk: userKey(sub), sk: "USAGE#" + week },
    UpdateExpression: "ADD #c :one SET #ttl = :ttl",
    ConditionExpression: "attribute_not_exists(#c) OR #c < :lim",
    ExpressionAttributeNames: { "#c": "count", "#ttl": "ttl" },
    ExpressionAttributeValues: { ":one": 1, ":lim": limit, ":ttl": ttl },
    ReturnValues: "UPDATED_NEW",
  }));
  return r.Attributes.count;
}

export async function releaseUsage(sub, week) {
  await ddb.send(new UpdateCommand({
    TableName: TABLE,
    Key: { pk: userKey(sub), sk: "USAGE#" + week },
    UpdateExpression: "ADD #c :minus",
    ConditionExpression: "#c > :zero",
    ExpressionAttributeNames: { "#c": "count" },
    ExpressionAttributeValues: { ":minus": -1, ":zero": 0 },
  })).catch(() => {});
}
