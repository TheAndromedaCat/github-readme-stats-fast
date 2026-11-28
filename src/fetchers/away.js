// @ts-check
import * as dotenv from "dotenv";
import { retryer } from "../common/retryer.js";
import {
  CustomError,
  logger,
  MissingParamError,
  request,
} from "../common/utils.js";

dotenv.config();

const GRAPHQL_AWAY_QUERY = `
  query userAwayInfo($login: String!) {
    user(login: $login) {
      name
      login
      status {
        emoji
        message
        indicatesLimitedAvailability
        expiresAt
        updatedAt
      }
      contributionsCollection {
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
      repositories(first: 1, ownerAffiliations: OWNER, orderBy: { field: PUSHED_AT, direction: DESC }) {
        nodes {
          pushedAt
        }
      }
    }
  }
`;

/**
 * GraphQL fetcher function for away status.
 *
 * @param {object} variables GraphQL query variables.
 * @param {string} token GitHub API token.
 * @returns {Promise<import("axios").AxiosResponse>} Axios response.
 */
const fetcher = (variables, token) => {
  return request(
    {
      query: GRAPHQL_AWAY_QUERY,
      variables,
    },
    {
      Authorization: `bearer ${token}`,
    },
  );
};

/**
 * Extract the most recent GitHub activity timestamp/date from a GraphQL user node.
 *
 * @param {any} user GraphQL user object.
 * @returns {{ lastActive: string | null, lastActivePrecision: "timestamp" | "date" | null }}
 */
const extractLastActive = (user) => {
  const pushedAt = user?.repositories?.nodes?.[0]?.pushedAt || null;

  let latestContributionDate = null;
  const weeks = user?.contributionsCollection?.contributionCalendar?.weeks || [];
  for (let w = weeks.length - 1; w >= 0 && !latestContributionDate; w--) {
    const days = weeks[w]?.contributionDays || [];
    for (let d = days.length - 1; d >= 0; d--) {
      if (days[d]?.contributionCount > 0 && days[d]?.date) {
        latestContributionDate = days[d].date;
        break;
      }
    }
  }

  if (pushedAt && latestContributionDate) {
    const pushedDateStr = new Date(pushedAt).toISOString().slice(0, 10);
    if (latestContributionDate > pushedDateStr) {
      return {
        lastActive: latestContributionDate,
        lastActivePrecision: "date",
      };
    }
    return {
      lastActive: pushedAt,
      lastActivePrecision: "timestamp",
    };
  }

  if (pushedAt) {
    return { lastActive: pushedAt, lastActivePrecision: "timestamp" };
  }

  if (latestContributionDate) {
    return { lastActive: latestContributionDate, lastActivePrecision: "date" };
  }

  return { lastActive: null, lastActivePrecision: null };
};

/**
 * Execute GraphQL fetch with PAT retryer or fallback to GITHUB_TOKEN.
 *
 * @param {string} username GitHub username.
 * @param {(variables: object, token: string) => Promise<any>=} customFetcher Optional fetcher override.
 * @returns {Promise<any>} GraphQL response.
 */
const fetchAwayGraphQL = async (username, customFetcher = fetcher) => {
  if (customFetcher !== fetcher) {
    return customFetcher(
      { login: username },
      process.env.PAT_1 || process.env.GITHUB_TOKEN || "",
    );
  }

  const hasPatTokens = Object.keys(process.env).some((key) =>
    /^PAT_\d*$/.test(key),
  );

  if (hasPatTokens || process.env.NODE_ENV === "test") {
    return retryer(customFetcher, { login: username });
  }

  if (process.env.GITHUB_TOKEN) {
    return customFetcher({ login: username }, process.env.GITHUB_TOKEN);
  }

  throw new CustomError("No GitHub API tokens found", CustomError.NO_TOKENS);
};

/**
 * @typedef {import("./types").AwayStatusData} AwayStatusData
 */

/**
 * Fetch GitHub profile status and recent activity for the Away Status card.
 *
 * @param {string} username GitHub username.
 * @param {(variables: object, token: string) => Promise<any>=} customFetcher Optional fetcher for testing.
 * @returns {Promise<AwayStatusData>} User away status data.
 */
const fetchAwayStatus = async (username, customFetcher) => {
  if (!username) {
    throw new MissingParamError(["username"]);
  }

  const res = await fetchAwayGraphQL(username, customFetcher);

  if (res?.data?.errors) {
    logger.error(res.data.errors);
    if (res.data.errors[0].type === "NOT_FOUND") {
      throw new CustomError(
        res.data.errors[0].message || "Could not fetch user.",
        CustomError.USER_NOT_FOUND,
      );
    }
    if (res.data.errors[0].message) {
      throw new CustomError(
        res.data.errors[0].message,
        res.statusText || CustomError.GRAPHQL_ERROR,
      );
    }
    throw new CustomError(
      "Something went wrong while trying to retrieve the away status data using the GraphQL API.",
      CustomError.GRAPHQL_ERROR,
    );
  }

  const user = res?.data?.data?.user;
  if (!user) {
    throw new CustomError("Could not fetch user.", CustomError.USER_NOT_FOUND);
  }

  const { lastActive, lastActivePrecision } = extractLastActive(user);

  const rawStatus = user.status || null;
  const status = rawStatus
    ? {
        emoji: rawStatus.emoji || null,
        message: rawStatus.message || null,
        indicatesLimitedAvailability: Boolean(
          rawStatus.indicatesLimitedAvailability,
        ),
        expiresAt: rawStatus.expiresAt || null,
        updatedAt: rawStatus.updatedAt || null,
      }
    : null;

  return {
    name: user.name || user.login,
    login: user.login,
    status,
    lastActive,
    lastActivePrecision,
  };
};

export { fetchAwayStatus, extractLastActive, GRAPHQL_AWAY_QUERY };
export default fetchAwayStatus;
