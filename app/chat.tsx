"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  Music2,
  RadioTower,
} from "lucide-react";
import type { useRoom } from "./use-room";
import { type Lang, localizeChatError, translations } from "@/lib/i18n";

const characterProfiles = [
  { id: "perfil-1", index: 1, image: "/art/profiles/perfil-1.png", position: "42% 18%" },
  { id: "perfil-2", index: 2, image: "/art/profiles/perfil-2.png", position: "50% 18%" },
  { id: "perfil-3", index: 3, image: "/art/profiles/perfil-3.png", position: "42% 20%" },
  { id: "perfil-4", index: 4, image: "/art/profiles/perfil-4.png", position: "48% 20%" },
] as const;

type CharacterId = (typeof characterProfiles)[number]["id"];

const quickReactions = [
  { id: "rose", payload: "🌹🌹🌹" },
  { id: "bolt", payload: "⚡⚡⚡" },
  { id: "alien", payload: "👽👽👽" },
  { id: "flame", payload: "🔥🔥🔥" },
] as const;

type ReactionId = (typeof quickReactions)[number]["id"];
type PaymentMethodId = "paypal" | "yape" | "binance";

/** Renders the horizontal brand vector mark for each request payment container. */
function PaymentLogo({ id }: { id: PaymentMethodId }) {
  if (id === "paypal") {
    return (
      <svg
        className="payment-logo-paypal"
        viewBox="0 0 124 31"
        fill="none"
        aria-hidden="true"
      >
        <path
          fill="#FFFFFF"
          d="M46.211,6.749h-6.839c-0.468,0-0.866,0.34-0.939,0.802l-2.766,17.537c-0.055,0.346,0.213,0.658,0.564,0.658h3.265c0.468,0,0.866-0.34,0.939-0.803l0.746-4.73c0.072-0.463,0.471-0.803,0.938-0.803h2.165c4.505,0,7.105-2.18,7.784-6.5c0.306-1.89,0.013-3.375-0.872-4.415C50.224,7.353,48.5,6.749,46.211,6.749z M47,13.154c-0.374,2.454-2.249,2.454-4.062,2.454h-1.032l0.724-4.583c0.043-0.277,0.283-0.481,0.563-0.481h0.473c1.235,0,2.4,0,3.002,0.704C47.027,11.668,47.137,12.292,47,13.154z"
        />
        <path
          fill="#FFFFFF"
          d="M66.654,13.075h-3.275c-0.279,0-0.52,0.204-0.563,0.481l-0.145,0.916l-0.229-0.332c-0.709-1.029-2.29-1.373-3.868-1.373c-3.619,0-6.71,2.741-7.312,6.586c-0.313,1.918,0.132,3.752,1.22,5.031c0.998,1.176,2.426,1.666,4.125,1.666c2.916,0,4.533-1.875,4.533-1.875l-0.146,0.91c-0.055,0.348,0.213,0.66,0.562,0.66h2.95c0.469,0,0.865-0.34,0.939-0.803l1.77-11.209C67.271,13.388,67.004,13.075,66.654,13.075z M62.089,19.449c-0.316,1.871-1.801,3.127-3.695,3.127c-0.951,0-1.711-0.305-2.199-0.883c-0.484-0.574-0.668-1.391-0.514-2.301c0.295-1.855,1.805-3.152,3.67-3.152c0.93,0,1.686,0.309,2.184,0.892C62.034,17.721,62.232,18.543,62.089,19.449z"
        />
        <path
          fill="#FFFFFF"
          d="M84.096,13.075h-3.291c-0.314,0-0.609,0.156-0.787,0.417l-4.539,6.686l-1.924-6.425c-0.121-0.402-0.492-0.678-0.912-0.678h-3.234c-0.393,0-0.666,0.384-0.541,0.754l3.625,10.638l-3.408,4.811c-0.268,0.379,0.002,0.9,0.465,0.9h3.287c0.312,0,0.604-0.152,0.781-0.408L84.564,13.97C84.826,13.592,84.557,13.075,84.096,13.075z"
        />
        <path
          fill="#38C0FF"
          d="M94.992,6.749h-6.84c-0.467,0-0.865,0.34-0.938,0.802l-2.766,17.537c-0.055,0.346,0.213,0.658,0.562,0.658h3.51c0.326,0,0.605-0.238,0.656-0.562l0.785-4.971c0.072-0.463,0.471-0.803,0.938-0.803h2.164c4.506,0,7.105-2.18,7.785-6.5c0.307-1.89,0.012-3.375-0.873-4.415C99.004,7.353,97.281,6.749,94.992,6.749z M95.781,13.154c-0.373,2.454-2.248,2.454-4.062,2.454h-1.031l0.725-4.583c0.043-0.277,0.281-0.481,0.562-0.481h0.473c1.234,0,2.4,0,3.002,0.704C95.809,11.668,95.918,12.292,95.781,13.154z"
        />
        <path
          fill="#38C0FF"
          d="M115.434,13.075h-3.273c-0.281,0-0.52,0.204-0.562,0.481l-0.145,0.916l-0.23-0.332c-0.709-1.029-2.289-1.373-3.867-1.373c-3.619,0-6.709,2.741-7.311,6.586c-0.312,1.918,0.131,3.752,1.219,5.031c1,1.176,2.426,1.666,4.125,1.666c2.916,0,4.533-1.875,4.533-1.875l-0.146,0.91c-0.055,0.348,0.213,0.66,0.564,0.66h2.949c0.467,0,0.865-0.34,0.938-0.803l1.771-11.209C116.053,13.388,115.785,13.075,115.434,13.075z M110.869,19.449c-0.314,1.871-1.801,3.127-3.695,3.127c-0.949,0-1.711-0.305-2.199-0.883c-0.484-0.574-0.666-1.391-0.514-2.301c0.297-1.855,1.805-3.152,3.67-3.152c0.93,0,1.686,0.309,2.184,0.892C110.816,17.721,111.014,18.543,110.869,19.449z"
        />
        <path
          fill="#38C0FF"
          d="M119.295,7.23l-2.807,17.858c-0.055,0.346,0.213,0.658,0.562,0.658h2.822c0.469,0,0.867-0.34,0.939-0.803l2.768-17.536c0.055-0.346-0.213-0.659-0.562-0.659h-3.16C119.578,6.749,119.338,6.953,119.295,7.23z"
        />
        <path
          fill="#FFFFFF"
          d="M7.266,29.154l0.523-3.322l-1.165-0.027H1.061L4.927,1.292C4.939,1.218,4.978,1.149,5.035,1.1c0.057-0.049,0.13-0.076,0.206-0.076h9.38c3.114,0,5.263,0.648,6.385,1.927c0.526,0.6,0.861,1.227,1.023,1.917c0.17,0.724,0.173,1.589,0.007,2.644l-0.012,0.077v0.676l0.526,0.298c0.443,0.235,0.795,0.504,1.065,0.812c0.45,0.513,0.741,1.165,0.864,1.938c0.127,0.795,0.085,1.741-0.123,2.812c-0.24,1.232-0.628,2.305-1.152,3.183c-0.482,0.809-1.096,1.48-1.825,2c-0.696,0.494-1.523,0.869-2.458,1.109c-0.906,0.236-1.939,0.355-3.072,0.355h-0.73c-0.522,0-1.029,0.188-1.427,0.525c-0.399,0.344-0.663,0.814-0.744,1.328l-0.055,0.299l-0.924,5.855l-0.042,0.215c-0.011,0.068-0.03,0.102-0.058,0.125c-0.025,0.021-0.061,0.035-0.096,0.035H7.266z"
        />
        <path
          fill="#38C0FF"
          d="M23.048,7.667L23.048,7.667L23.048,7.667c-0.028,0.179-0.06,0.362-0.096,0.55c-1.237,6.351-5.469,8.545-10.874,8.545H9.326c-0.661,0-1.218,0.48-1.321,1.132l0,0l0,0L6.596,26.83l-0.399,2.533c-0.067,0.428,0.263,0.814,0.695,0.814h4.881c0.578,0,1.069-0.42,1.16-0.99l0.048-0.248l0.919-5.832l0.059-0.32c0.09-0.572,0.582-0.992,1.16-0.992h0.73c4.729,0,8.431-1.92,9.513-7.476c0.452-2.321,0.218-4.259-0.978-5.622C24.022,8.286,23.573,7.945,23.048,7.667z"
        />
        <path
          fill="#9EE4FF"
          d="M21.754,7.151c-0.189-0.055-0.384-0.105-0.584-0.15c-0.201-0.044-0.407-0.083-0.619-0.117c-0.742-0.12-1.555-0.177-2.426-0.177h-7.352c-0.181,0-0.353,0.041-0.507,0.115C9.927,6.985,9.675,7.306,9.614,7.699L8.05,17.605l-0.045,0.289c0.103-0.652,0.66-1.132,1.321-1.132h2.752c5.405,0,9.637-2.195,10.874-8.545c0.037-0.188,0.068-0.371,0.096-0.55c-0.313-0.166-0.652-0.308-1.017-0.429C21.941,7.208,21.848,7.179,21.754,7.151z"
        />
        <path
          fill="#FFFFFF"
          d="M9.614,7.699c0.061-0.393,0.313-0.714,0.652-0.876c0.155-0.074,0.326-0.115,0.507-0.115h7.352c0.871,0,1.684,0.057,2.426,0.177c0.212,0.034,0.418,0.073,0.619,0.117c0.2,0.045,0.395,0.095,0.584,0.15c0.094,0.028,0.187,0.057,0.278,0.086c0.365,0.121,0.704,0.264,1.017,0.429c0.368-2.347-0.003-3.945-1.272-5.392C20.378,0.682,17.853,0,14.622,0h-9.38c-0.66,0-1.223,0.48-1.325,1.133L0.01,25.898c-0.077,0.49,0.301,0.932,0.795,0.932h5.791l1.454-9.225L9.614,7.699z"
        />
      </svg>
    );
  }

  if (id === "yape") {
    return (
      <svg
        className="payment-logo-yape"
        viewBox="0 108 318 144"
        fill="none"
        aria-hidden="true"
      >
        <g transform="translate(-255.88, 85.1) scale(1.35)">
          <path
            fill="#00CCB4"
            d="M271.709,60.054c0,21.788-18.395,39.45-41.086,39.45c-2.416,0-4.787-0.201-7.092-0.584c-1.138-0.19-2.263-0.429-3.365-0.707c-1.194-0.301-2.367-0.649-3.515-1.05c-0.949-0.128-1.855,0.118-2.752,0.661c-1.612,0.976-8.89,5.714-10.743,6.6c-0.547,0.256-1.118,0.422-1.689,0.536c-1.031,0.206-1.761-0.564-1.818-1.783c-0.102-2.098,1.497-12.776,1.401-14.178c-0.131-0.96-0.49-1.788-0.959-2.549c-6.558-6.994-10.55-16.245-10.55-26.395c0-21.79,18.393-39.45,41.083-39.45c0.218,0,0.434,0.002,0.65,0.004c1.504,0.023,2.986,0.122,4.446,0.296c2.075,0.246,4.102,0.641,6.07,1.175c0.025,0.003,0.056,0.015,0.083,0.02c7.225,1.971,13.646,5.794,18.657,10.905C267.46,40.068,271.709,49.581,271.709,60.054z"
          />
          <path
            fill="#881698"
            d="M237.959,79.115c-0.372,0-0.751-0.091-1.103-0.283c-1.122-0.61-1.537-2.015-0.928-3.138l16.05-29.507c0.612-1.123,2.016-1.538,3.138-0.925c1.123,0.61,1.537,2.015,0.928,3.138l-16.05,29.507C239.575,78.677,238.78,79.115,237.959,79.115z"
          />
          <path
            fill="#881698"
            d="M221.081,44.268c-0.963,0-1.896,0.093-2.767,0.27c-1.488,0.305-2.81,0.828-3.925,1.556c-1.126,0.731-2.052,1.678-2.748,2.813c-0.697,1.132-1.135,2.416-1.304,3.814c-0.153,1.257-0.103,2.419,0.145,3.457c0.253,1.057,0.766,2.041,1.522,2.924c0.742,0.868,1.755,1.68,3.011,2.417c1.237,0.728,2.783,1.414,4.594,2.041c1.733,0.622,3.221,1.205,4.419,1.732c1.169,0.517,2.104,1.057,2.785,1.607c0.647,0.524,1.097,1.097,1.334,1.699c0.239,0.606,0.308,1.342,0.205,2.185c-0.096,0.811-0.362,1.523-0.788,2.118c-0.431,0.597-0.991,1.087-1.666,1.453c-0.693,0.371-1.509,0.625-2.433,0.751c-0.464,0.062-0.952,0.094-1.45,0.094c-0.514,0-1.055-0.034-1.606-0.101c-1.146-0.138-1.791-0.4-2.767-0.798l-0.093-0.036c-1-0.406-1.645-0.961-2.325-1.592c-0.698-0.645-1.233-1.436-1.598-2.353c-0.364-0.92-0.523-1.99-0.472-3.187c0.073-0.642-0.11-1.273-0.517-1.783c-0.41-0.51-0.996-0.835-1.651-0.916c-0.1-0.013-0.205-0.019-0.306-0.019c-1.245,0-2.297,0.92-2.447,2.139v0.005l-0.001,0.006c-0.16,1.684-0.041,3.3,0.355,4.798c0.4,1.52,1.123,2.894,2.146,4.09c1.189,1.391,2.326,2.284,3.797,2.991c1.581,0.757,3.114,1.32,5.464,1.605c0.664,0.081,1.324,0.122,1.958,0.122c1.029,0,2.033-0.109,2.983-0.321c1.542-0.345,2.922-0.92,4.101-1.713c1.186-0.795,2.169-1.808,2.921-3.009c0.755-1.203,1.23-2.581,1.416-4.094c0.144-1.182,0.094-2.29-0.146-3.299c-0.234-1.001-0.613-1.917-1.122-2.719c-0.505-0.793-1.106-1.499-1.789-2.094c-0.675-0.591-1.4-1.094-2.152-1.496l-0.007-0.003l-0.006-0.002c-0.802-0.398-1.745-0.828-2.807-1.278c-1.058-0.448-2.303-0.944-3.696-1.472c-1.414-0.511-2.57-0.986-3.446-1.412c-0.857-0.415-1.526-0.843-1.991-1.265c-0.431-0.394-0.709-0.819-0.831-1.262c-0.13-0.472-0.154-1.037-0.077-1.679c0.166-1.372,0.853-2.388,2.103-3.106c0.958-0.55,2.153-0.83,3.55-0.83c0.566,0,1.17,0.047,1.794,0.138c2.555,0.379,5.26,2.834,5.225,5.886c-0.073,0.648,0.114,1.284,0.525,1.798c0.413,0.518,1.007,0.848,1.671,0.928c0.103,0.011,0.207,0.019,0.311,0.019c1.175,0,2.178-0.807,2.435-1.915l0.019-0.01l0.025-0.248c0.17-1.636,0.033-2.938-0.456-4.359c-0.428-1.229-0.776-1.687-1.418-2.518c-0.089-0.114-0.181-0.236-0.283-0.369c-0.811-1.065-1.672-1.797-2.971-2.529c-1.511-0.851-2.992-1.341-4.667-1.543C222.455,44.311,221.754,44.268,221.081,44.268L221.081,44.268z"
          />
        </g>
        <path
          fill="#FFFFFF"
          d="M297.795,177.02c-1.441-0.54-2.943-0.532-4.448-0.511c-7.903,0.115-15.79,0.593-23.669,1.199c-7.721,0.597-15.429,1.348-23.122,2.234c-2.21,0.254-4.418,0.505-6.775,0.773c1.327-4.597,2.611-9.057,3.956-13.729c1.525,2.265,3.451,3.429,5.87,3.731c1.71,0.216,3.383-0.06,5.022-0.54c5.641-1.643,9.976-5.168,13.383-9.785c7.119-9.653,9.828-20.671,9.479-32.519c-0.083-2.816-0.705-5.582-2.058-8.112c-1.481-2.785-3.681-4.591-6.906-4.994c-4.685-0.585-8.341,1.212-11.229,4.804c-0.469,0.584-0.868,1.219-1.463,2.062c0-1.023,0.067-1.782-0.014-2.527c-0.179-1.656-1.307-2.563-2.955-2.358c-3.687,0.458-6.494,2.092-7.635,5.875c-0.233,0.774-0.513,1.533-0.729,2.311c-2.179,7.862-4.327,15.729-6.529,23.582c-0.883,3.147-1.604,6.34-2.712,9.421c-0.631,1.756-1.59,3.265-3.374,4.054c-1.624,0.721-2.42,0.281-2.618-1.479c-0.188-1.662,0.04-3.31,0.311-4.946c1.252-7.618,3.532-14.969,5.763-22.334c0.9-2.982,2.085-5.879,2.765-8.922c0.467-2.083-0.247-3.398-2.202-4.282c-0.776-0.35-1.587-0.579-2.441-0.641c-3-0.224-4.4,0.646-5.514,3.421c-0.105,0.266-0.092,0.629-0.448,0.751c-4.12-4.288-10.102-4.411-14.895-1.317c-2.59,1.669-4.78,3.765-6.685,6.163c-5.067,6.388-8.238,13.689-10.236,21.529c-1.396,5.483-2.217,11.032-1.157,16.695c1.228,6.56,5.709,10.069,12.23,9.429c4.779-0.469,8.143-3.179,10.595-7.169c0.203-0.329,0.289-0.765,0.706-0.994c0.5,4.094,3.282,6.229,7.333,5.753c2.133-0.248,4.115-0.926,6.055-1.87c0.019,0.151,0.063,0.271,0.041,0.37c-0.847,3.119-1.717,6.234-2.537,9.36c-0.17,0.641-0.616,0.7-1.112,0.771c-2.328,0.326-4.655,0.644-6.981,0.97c-11.937,1.672-23.833,3.593-35.7,5.702c-1.787,0.318-3.572,0.634-5.471,0.969c0.096-0.335,0.136-0.481,0.18-0.626c6.067-19.865,12.133-39.732,18.201-59.598c0.429-1.404,0.837-2.811,0.835-4.292c-0.002-2.023-0.913-2.963-2.936-2.773c-4.758,0.452-8.732,2.186-10.714,6.956c-0.31,0.745-0.678,1.469-0.953,2.228c-1.39,3.832-2.698,7.696-4.148,11.507c-2.481,6.513-5.141,12.952-8.989,18.812c-1.251,1.909-2.637,3.712-4.458,5.121c-1.05,0.814-2.182,1.449-3.563,1.486c-1.918,0.052-2.6-0.611-2.524-2.545c0.057-1.43,0.355-2.826,0.717-4.207c1.527-5.774,3.749-11.319,5.515-17.011c0.914-2.938,1.892-5.865,2.006-8.985c0.042-1.186-0.407-2.08-1.363-2.765c-2.396-1.715-5.071-2.198-7.911-1.67c-2.208,0.407-2.985,1.555-2.493,3.856c0.445,2.096,0.209,4.037-0.606,5.971c-0.434,1.028-0.798,2.087-1.171,3.135c-2.216,6.227-5.024,12.252-6.257,18.809c-0.708,3.766-1.227,7.534-0.565,11.36c0.783,4.506,3.676,6.939,8.24,6.979c1.592,0.014,3.147-0.206,4.681-0.624c3.972-1.08,7.281-3.232,10.254-6.547c-0.061,0.498-0.053,0.693-0.11,0.864c-1.79,5.445-3.596,10.884-5.368,16.334c-0.187,0.571-0.528,0.736-1.046,0.891c-6.758,2.028-13.07,5.015-18.943,8.917c-7.218,4.793-13.514,10.484-17.539,18.337c-2.792,5.445-4.784,11.095-4.467,17.346c0.284,5.625,3.465,9.569,8.938,10.924c7.087,1.748,13.42,0.067,19.089-4.38c5.124-4.021,8.797-9.236,12.019-14.807c3.8-6.565,6.804-13.506,9.53-20.559l0.092-0.244l1.858-4.886l3.301-0.667c0.099-0.027,0.199-0.047,0.303-0.068c1.406-0.283,2.812-0.568,4.217-0.85c13.65-2.761,27.304-5.489,41.072-7.594c0.966-0.148,0.889,0.116,0.709,0.847c-0.475,1.903-0.936,3.823-0.758,5.815c0.121,1.335,0.732,2.119,2.049,2.261c3.707,0.394,6.734-0.753,7.952-4.206c0.643-1.816,1.171-3.664,1.643-5.527c0.159-0.636,0.433-0.922,1.149-0.998c2.948-0.309,5.885-0.739,8.831-1.069c14.593-1.629,29.223-2.851,43.856-4.025c2.299-0.181,4.617-0.253,6.867-0.864c1.356-0.366,2.402-1.078,2.755-2.505c0.249-1.007,0.472-2.031,0.564-3.061C300.395,178.84,299.594,177.691,297.795,177.02z M246.605,157.975c2.133-7.754,4.123-15.552,7.584-22.858c0.893-1.885,1.979-3.66,3.463-5.156c1.094-1.101,2.396-1.785,3.926-2.054c1.881-0.328,3.232,0.398,3.979,2.161c0.394,0.93,0.631,2.395,0.608,3.992c-0.229,4.916-1.908,9.696-3.972,14.364c-1.221,2.755-2.667,5.388-4.643,7.685c-1.766,2.054-3.757,3.784-6.597,4.122c-1.439,0.17-2.739-0.198-3.912-1.065C246.608,158.847,246.469,158.482,246.605,157.975z M224.395,134.187c-0.167,3.508-1.261,6.801-2.439,10.055c-1.556,4.306-3.262,8.553-5.413,12.604c-0.887,1.671-1.872,3.279-3.238,4.612c-0.898,0.874-1.902,1.567-3.192,1.718c-2.27,0.266-3.824-0.714-4.481-2.9c-0.816-2.717-0.382-5.431,0.232-8.105c1.475-6.422,3.897-12.401,8.447-17.331c1.311-1.423,2.734-2.717,4.45-3.645c0.503-0.271,1.039-0.513,1.591-0.667c2.562-0.707,3.952,0.325,4.042,2.968C224.402,133.724,224.395,133.956,224.395,134.187z M159.118,212.674c-2.837,6.523-6.237,12.712-10.937,18.108c-1.94,2.224-4.165,4.118-6.75,5.546c-1.177,0.647-2.479,1.386-3.79,0.508c-1.259-0.844-1.136-2.294-1-3.597c0.51-4.897,2.577-9.128,5.645-12.924c4.901-6.067,10.786-10.839,18.059-13.799c0.284-0.116,0.575-0.216,0.868-0.315c0.069-0.024,0.149-0.013,0.414-0.027C160.898,208.452,160.032,210.573,159.118,212.674z"
        />
        <path
          fill="#FFFFFF"
          d="M288.35,147.698l0.37-1.712l1.911-0.204c5.953-0.677,11.324-2.862,16.117-6.48c4.69-3.536,7.984-7.926,8.902-13.919c1.084-7.063-2.504-12.387-9.519-13.677c-4.235-0.779-8.091,0.412-11.635,2.709c-4.278,2.778-7.416,6.608-9.734,11.083c-4.306,8.312-6.182,17.264-6.755,26.534c0.039,2.176,0.202,4.327,0.741,6.429c1.193,4.637,3.857,7.779,8.784,8.695c7.51,1.396,17.917-3.543,21.485-10.337c1.2-2.291,1.799-4.769,1.118-7.371c-0.56-2.126-1.983-2.662-3.847-1.497c-1.226,0.769-2.116,1.894-3.118,2.906c-2.694,2.723-5.719,4.939-9.586,5.682c-2.566,0.492-4.688-0.849-5.406-3.36c-0.479-1.692-0.285-3.359,0.069-5.038L288.35,147.698z M291.476,135.84c1.503-5.308,3.559-10.321,7.632-14.25c0.412-0.397,0.884-0.749,1.378-1.035c2.51-1.443,4.776-0.107,4.794,2.931c-0.046,0.644-0.12,1.417-0.42,2.128c-2.434,5.718-6.536,9.473-12.719,10.776C291.617,136.502,291.286,136.518,291.476,135.84z"
        />
      </svg>
    );
  }

  return (
    <svg
      className="payment-logo-binance"
      viewBox="0 0 632.014 126.611"
      fill="none"
      aria-hidden="true"
    >
      <polygon
        fill="#F3BA2F"
        points="38.171,53.203 62.759,28.616 87.36,53.216 101.667,38.909 62.759,0 23.864,38.896"
      />
      <rect
        x="3.644"
        y="53.188"
        transform="matrix(0.7071 0.7071 -0.7071 0.7071 48.7933 8.8106)"
        fill="#F3BA2F"
        width="20.233"
        height="20.234"
      />
      <polygon
        fill="#F3BA2F"
        points="38.171,73.408 62.759,97.995 87.359,73.396 101.674,87.695 101.667,87.703 62.759,126.611 23.863,87.716 23.843,87.696"
      />
      <rect
        x="101.64"
        y="53.189"
        transform="matrix(-0.7071 0.7071 -0.7071 -0.7071 235.5457 29.0503)"
        fill="#F3BA2F"
        width="20.234"
        height="20.233"
      />
      <polygon
        fill="#F3BA2F"
        points="77.271,63.298 77.277,63.298 62.759,48.78 52.03,59.509 52.029,59.509 50.797,60.742 48.254,63.285 48.254,63.285 48.234,63.305 48.254,63.326 62.759,77.831 77.277,63.313 77.284,63.305"
      />
      <path
        fill="#F3BA2F"
        d="M148.37,30.679h31.117c7.723,0,13.563,1.982,17.521,5.946c3.063,3.07,4.594,6.875,4.594,11.414v0.192c0,1.918-0.237,3.613-0.714,5.083c-0.476,1.472-1.112,2.797-1.907,3.98c-0.793,1.184-1.715,2.223-2.763,3.117c-1.049,0.896-2.176,1.664-3.383,2.302c3.882,1.472,6.938,3.469,9.166,5.995c2.227,2.527,3.342,6.028,3.342,10.503v0.191c0,3.07-0.59,5.755-1.771,8.058c-1.181,2.301-2.873,4.22-5.076,5.755c-2.203,1.535-4.852,2.685-7.948,3.453c-3.096,0.767-6.527,1.15-10.292,1.15H148.37V30.679z M176.376,57.822c3.262,0,5.852-0.558,7.769-1.678c1.918-1.119,2.877-2.926,2.877-5.419v-0.192c0-2.237-0.832-3.947-2.494-5.131c-1.663-1.183-4.061-1.775-7.193-1.775h-14.579v14.195H176.376z M180.309,84.871c3.261,0,5.817-0.59,7.673-1.774c1.854-1.183,2.782-3.022,2.782-5.516V77.39c0-2.238-0.864-4.012-2.59-5.324c-1.727-1.309-4.508-1.965-8.345-1.965h-17.073v14.771H180.309z"
      />
      <path fill="#F3BA2F" d="M223.875,30.679h14.772v67.141h-14.772V30.679z" />
      <path
        fill="#F3BA2F"
        d="M261.02,30.679h13.618l31.461,41.34v-41.34h14.579v67.141h-12.564l-32.516-42.682v42.682H261.02V30.679z"
      />
      <path
        fill="#F3BA2F"
        d="M365.398,30.2h13.619l28.776,67.62H392.35l-6.139-15.058h-28.391l-6.138,15.058h-15.061L365.398,30.2z M380.936,69.716l-8.921-21.772l-8.918,21.772H380.936z"
      />
      <path
        fill="#F3BA2F"
        d="M423.738,30.679h13.621l31.459,41.34v-41.34h14.579v67.141h-12.564l-32.516-42.682v42.682h-14.579V30.679z"
      />
      <path
        fill="#F3BA2F"
        d="M536.557,98.97c-4.926,0-9.496-0.896-13.717-2.685s-7.865-4.236-10.934-7.338c-3.07-3.101-5.469-6.762-7.193-10.982c-1.727-4.221-2.59-8.729-2.59-13.525v-0.191c0-4.796,0.863-9.287,2.59-13.476c1.725-4.188,4.123-7.865,7.193-11.03c3.068-3.165,6.746-5.66,11.029-7.482s9.018-2.733,14.197-2.733c3.131,0,5.992,0.257,8.582,0.767c2.59,0.513,4.939,1.215,7.051,2.11c2.111,0.896,4.059,1.983,5.852,3.261c1.787,1.28,3.451,2.686,4.986,4.221l-9.398,10.838c-2.625-2.365-5.293-4.221-8.01-5.563c-2.719-1.342-5.771-2.014-9.16-2.014c-2.814,0-5.42,0.544-7.816,1.631c-2.398,1.087-4.461,2.589-6.188,4.507c-1.725,1.918-3.068,4.141-4.029,6.666c-0.957,2.527-1.436,5.228-1.436,8.105v0.191c0,2.877,0.479,5.596,1.436,8.152c0.961,2.559,2.285,4.796,3.982,6.714c1.693,1.918,3.74,3.438,6.137,4.557c2.4,1.12,5.037,1.678,7.914,1.678c3.838,0,7.08-0.703,9.734-2.11c2.654-1.405,5.293-3.324,7.914-5.755l9.4,9.496c-1.727,1.855-3.52,3.518-5.371,4.987c-1.855,1.472-3.885,2.734-6.092,3.79c-2.205,1.054-4.621,1.855-7.24,2.397C542.756,98.697,539.816,98.97,536.557,98.97z"
      />
      <path
        fill="#F3BA2F"
        d="M581.467,30.679h50.547v13.141h-35.967v13.62h31.652v13.14h-31.652v14.1h36.449v13.14h-51.029V30.679z"
      />
    </svg>
  );
}

const reactionByPayload = new Map<string, ReactionId>(
  quickReactions.map((r) => [r.payload, r.id]),
);

// All contours sit on the same 16 × 16 grid so highlights stay readable at chat size.
const reactionArt = {
  rose: (
    <>
      <path fill="#287452" d="M9 7h2v3h-1v2H8v2H7v2H5v-3h2v-2h1V9h1zM2 9h3v1h2v3H4v-1H3v-1H2zM11 10h3v2h-2v1H9v-2h2z" />
      <path fill="#89d476" d="M2 9h3v1h1v1H4v-1H2zM11 10h3v1h-3z" />
      <path fill="#9c2451" d="M7 1h5v1h2v2h1v3h-1v2h-3v1H8V9H6V8H5V6H4V3h1V2h2z" />
      <path fill="#ed476a" d="M7 2h5v1h2v3h-2v2H8V7H6V5H5V3h2z" />
      <path fill="#ff99a7" d="M7 2h4v1H8v1H6V3h1zM10 4h3v2h-1V5h-2z" />
      <path fill="#bd2954" d="M8 4h2v1H9v1h2v1H8z" />
    </>
  ),
  bolt: (
    <>
      <path fill="#d77928" d="M8 0h6v2h-1v2h-1v2h-1v1h3v2h-2v2h-2v2H8v2H6v1H4v-3h1v-2h1v-1H2V8h1V6h2V4h1V2h2z" />
      <path fill="#ffc84a" d="M8 1h5v1h-1v2h-2v2H9v2h4v1h-2v2H9v2H7v1H6v-2h1V9H3V8h1V6h2V4h1V2h1z" />
      <path fill="#fff3a5" d="M8 1h4v1H9v2H8v2H6v2H4V6h2V4h1V2h1z" />
    </>
  ),
  alien: (
    <>
      <path fill="#386950" d="M5 1h6v1h2v1h1v2h1v5h-1v2h-2v1h-1v1H9v1H7v-1H5v-1H4v-1H2v-2H1V5h1V3h1V2h2z" />
      <path fill="#93df79" d="M5 2h6v1h2v2h1v4h-1v2h-2v2H9v1H7v-1H5v-2H3V9H2V5h1V3h2z" />
      <path fill="#c8f5a1" d="M5 3h4v1H6v1H4V4h1z" />
      <path fill="#253344" d="M3 6h2v1h2v3H5V9H4V8H3zM11 6h2v2h-1v1h-1v1H9V7h2zM7 11h2v1H7z" />
    </>
  ),
  flame: (
    <>
      <path fill="#c24847" d="M8 0h2v2h1v2h1v2h1V5h1v3h1v4h-1v2h-2v1h-2v1H6v-1H4v-1H2v-2H1V9h1V7h1V5h2v2h1V4h1V2h1z" />
      <path fill="#ff843e" d="M8 2h1v2h1v2h1v2h2V7h1v4h-1v2h-2v1H5v-1H3v-2H2V9h2V7h1v2h2V5h1z" />
      <path fill="#ffce63" d="M8 6h1v3h1v2h1v-1h1v3h-2v2H6v-1H5v-1H4v-3h1v1h2V9h1z" />
      <path fill="#fff0a3" d="M8 11h1v2h1v1H7v-1H6v-1h2z" />
    </>
  ),
} satisfies Record<ReactionId, React.ReactNode>;

function ReactionSprites({ id, size }: { id: ReactionId; size: number }) {
  return [0, 1, 2].map((index) => (
    <span
      key={index}
      className={`rx-sprite rx-${id}`}
      style={{ "--rx-i": index } as React.CSSProperties}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges">
        {reactionArt[id]}
      </svg>
    </span>
  ));
}

export default function Chat({
  channel,
  lang,
}: {
  channel: ReturnType<typeof useRoom>;
  lang: Lang;
}) {
  const t = translations[lang].chat;
  const [tab, setTab] = useState<"chat" | "request">("chat"),
    [pickingProfile, setPickingProfile] = useState(false);
  const [selectedChar, setSelectedChar] = useState<CharacterId | null>(null),
    [usernameDraft, setUsernameDraft] = useState(""),
    [message, setMessage] = useState(""),
    [song, setSong] = useState(""),
    [artist, setArtist] = useState("");
  const [sending, setSending] = useState(false),
    [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null),
    stick = useRef(true),
    pending = useRef({ key: "", nonce: "" }),
    cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const savedChar = localStorage.getItem("cocoteo.character");
      if (characterProfiles.some((c) => c.id === savedChar)) {
        setSelectedChar(savedChar as CharacterId);
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!error || cooldownTimer.current) return;
    const timer = setTimeout(() => setError(""), 1600);
    return () => clearTimeout(timer);
  }, [error]);

  const hasProfile = Boolean(channel.alias) && !pickingProfile;
  const activeChar =
    characterProfiles.find((c) => c.id === selectedChar) ?? characterProfiles[0];
  const listeners = channel.online ? channel.room?.listeners : null;
  const listenerLabel = listeners == null
    ? t.listenerUnavailable
    : `${listeners} ${listeners === 1 ? t.listenerSingular : t.listenerPlural}`;
  const rows =
    (tab === "chat" ? channel.room?.messages : channel.room?.requests) || [];
  const last = rows.at(-1)?.id;
  useEffect(() => {
    if (list.current && stick.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [last, tab]);
  function select(next: typeof tab) {
    setTab(next);
    setError("");
    stick.current = true;
  }
  function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const clean = usernameDraft.trim();
    if (!selectedChar || !clean) return;
    channel.rename(clean);
    localStorage.setItem("cocoteo.character", selectedChar);
    setPickingProfile(false);
    setError("");
    requestAnimationFrame(() => field.current?.focus());
  }
  async function postMessage(
    kind: "chat" | "request",
    body: string,
    artistValue: string,
  ) {
    if (!hasProfile || !body || sending) return false;
    setSending(true);
    setError("");
    const payload = {
      alias: channel.alias,
      kind,
      body,
      artist: kind === "request" ? artistValue : "",
    };
    const key = JSON.stringify(payload);
    if (key !== pending.current.key)
      pending.current = { key, nonce: crypto.randomUUID() };
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, nonce: pending.current.nonce }),
      });
      if (!res.ok)
        throw Error(
          (
            ((await res.json()) as { error?: string }).error ||
            "No se pudo enviar"
          ).replace(/\.$/, ""),
        );
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
      cooldownTimer.current = setTimeout(() => {
        cooldownTimer.current = null;
        setError((curr) => (curr.includes("Espera un momento") ? "" : curr));
      }, 1520);
      pending.current = { key: "", nonce: "" };
      stick.current = true;
      return true;
    } catch (e) {
      setError(
        (e instanceof Error ? e.message : "No se pudo enviar").replace(
          /\.$/,
          "",
        ),
      );
      return false;
    } finally {
      setSending(false);
    }
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    const body = (tab === "chat" ? message : song).trim();
    const artistValue = tab === "request" ? artist.trim() : "";
    if (tab === "request" && !artistValue) return;
    if (await postMessage(tab, body, artistValue)) {
      if (tab === "chat") setMessage("");
      else {
        setSong("");
        setArtist("");
      }
      field.current?.focus();
    }
  }
  const canSend =
    hasProfile &&
    channel.online &&
    !sending &&
    (tab === "chat" ? message.trim() : song.trim() && artist.trim());
  const displayError = error ? localizeChatError(error, lang) : "";
  const paypalMe = process.env.NEXT_PUBLIC_PAYPAL_ME?.trim();
  const paypalBusiness =
    process.env.NEXT_PUBLIC_PAYPAL_BUSINESS?.trim() ||
    "jose.1manuel2k@gmail.com";
  const requestLabel =
    song.trim() && artist.trim()
      ? `${t.paypalPrefix}: ${song.trim()} - ${artist.trim()}`
      : t.paypalDefaultItem;
  const paypalHref = paypalMe
    ? `https://www.paypal.com/paypalme/${encodeURIComponent(paypalMe)}/1USD`
    : `https://www.paypal.com/cgi-bin/webscr?${new URLSearchParams({
        cmd: "_xclick",
        business: paypalBusiness,
        item_name: requestLabel,
        amount: "1.00",
        currency_code: "USD",
        no_shipping: "1",
      }).toString()}`;
  const paymentMethods: Array<{
    id: PaymentMethodId;
    label: string;
    href?: string;
  }> = [
    { id: "paypal", label: t.paypalCta, href: paypalHref },
    { id: "yape", label: t.yapeCta, href: process.env.NEXT_PUBLIC_YAPE_URL?.trim() || undefined },
    {
      id: "binance",
      label: t.binanceCta,
      href: process.env.NEXT_PUBLIC_BINANCE_URL?.trim() || undefined,
    },
  ];
  return (
    <section className="chat chat-glass" aria-labelledby="chat-title">
      <div className="chat-inner">
        <div className="chat-heading">
          <div className="chat-icon" aria-hidden="true">
            <RadioTower size={20} />
          </div>
          <h2 id="chat-title">{t.title}</h2>
          <div
            className={"chat-status-pill" + (channel.online ? " connected" : "")}
            aria-live="polite"
          >
            <span className="chat-connection">
              <span className="status-dot" aria-hidden="true" />
              {channel.online ? t.online : t.connecting}
            </span>
            <span className="chat-listeners" aria-label={listenerLabel} title={listenerLabel}>
              <b>{listeners ?? "—"}</b>
            </span>
          </div>
        </div>
      <div className="tabs" role="group" aria-label={t.roomAria}>
        <button aria-pressed={tab === "chat"} onClick={() => select("chat")}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M14 19C17.771 19 19.657 19 20.828 17.828C21.999 16.656 22 14.771 22 11C22 7.229 22 5.343 20.828 4.172C19.656 3.001 17.771 3 14 3H10C6.229 3 4.343 3 3.172 4.172C2.001 5.344 2 7.229 2 11C2 14.771 2 16.657 3.172 17.828C3.825 18.482 4.7 18.771 6 18.898"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              stroke="currentColor"
            />
            <path
              d="M14 19C12.764 19 11.402 19.5 10.159 20.145C8.161 21.182 7.162 21.701 6.67 21.37C6.178 21.039 6.271 20.015 6.458 17.966L6.5 17.5"
              strokeWidth="2"
              strokeLinecap="round"
              stroke="currentColor"
            />
          </svg>
          {t.tabChat}
        </button>
        <button
          aria-pressed={tab === "request"}
          onClick={() => select("request")}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M3 11H15V13H3V11ZM3 6H15V8H3V6ZM3 16H12V18H3V16ZM17 7V15.05C16.6577 14.9805 16.3046 14.9835 15.9636 15.0588C15.6225 15.1341 15.301 15.28 15.0198 15.4872C14.7386 15.6943 14.5039 15.9581 14.3308 16.2615C14.1578 16.5649 14.0503 16.9012 14.0152 17.2488C13.9801 17.5963 14.0182 17.9473 14.127 18.2792C14.2359 18.6111 14.4131 18.9164 14.6472 19.1757C14.8813 19.4349 15.1671 19.6421 15.4863 19.7841C15.8054 19.9261 16.1507 19.9996 16.5 20C17.163 20 17.7989 19.7366 18.2678 19.2678C18.7366 18.7989 19 18.163 19 17.5V8H21V6H18C17.45 6 17 6.45 17 7Z"
              fill="currentColor"
            />
          </svg>
          {t.tabRequests}
        </button>
        <button
          type="button"
          className="profile-tab-edit"
          aria-label={t.editProfile}
          title={t.editProfile}
          aria-pressed={pickingProfile}
          onClick={() => {
            if (channel.alias) {
              setUsernameDraft(channel.alias);
              setPickingProfile((v) => !v);
            } else if (!selectedChar) {
              setSelectedChar(characterProfiles[0].id);
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M18.9524 1.04712C18.2811 0.376618 17.3711 0 16.4224 0C15.4736 0 14.5636 0.376618 13.8924 1.04712L12.9994 1.93912L18.0604 6.99912L18.9524 6.10812C19.6229 5.43685 19.9995 4.52688 19.9995 3.57812C19.9995 2.62935 19.6229 1.71838 18.9524 1.04712ZM1.94036 12.9991L11.9384 2.99912L16.9984 8.06012L7.00136 18.0601C6.59504 18.4667 6.08366 18.7524 5.52436 18.8851L0.924356 19.9791C0.799739 20.0089 0.669568 20.0063 0.546259 19.9715C0.42295 19.9367 0.310614 19.8708 0.219964 19.7803C0.129314 19.6897 0.0633727 19.5775 0.0284298 19.4542C-0.00651306 19.3309 -0.00929281 19.2008 0.0203556 19.0761L1.11636 14.4741C1.24936 13.9151 1.53536 13.4041 1.94136 12.9981M0.750356 0.999116H12.5254L11.0254 2.49912H0.750356C0.551443 2.49912 0.360678 2.4201 0.220025 2.27945C0.0793731 2.13879 0.000355577 1.94803 0.000355577 1.74912C0.000355577 1.5502 0.0793731 1.35944 0.220025 1.21879C0.360678 1.07813 0.551443 0.999116 0.750356 0.999116ZM0.750356 4.99912H8.52636L7.02636 6.49912H0.750356C0.551443 6.49912 0.360678 6.4201 0.220025 6.27945C0.0793731 6.13879 0.000355577 5.94803 0.000355577 5.74912C0.000355577 5.5502 0.0793731 5.35944 0.220025 5.21879C0.360678 5.07813 0.551443 4.99912 0.750356 4.99912ZM0.750356 8.99912H4.52636L3.02636 10.4991H0.750356C0.551443 10.4991 0.360678 10.4201 0.220025 10.2794C0.0793731 10.1388 0.000355577 9.94803 0.000355577 9.74912C0.000355577 9.5502 0.0793731 9.35944 0.220025 9.21879C0.360678 9.07813 0.551443 8.99912 0.750356 8.99912Z"
              fill="currentColor"
            />
          </svg>
        </button>
      </div>
      <div
        className="messages"
        ref={list}
        onScroll={(e) => {
          const n = e.currentTarget;
          stick.current = n.scrollHeight - n.scrollTop - n.clientHeight < 60;
        }}
        role="log"
        aria-label={tab === "chat" ? t.logChatAria : t.logRequestsAria}
        aria-live="polite"
      >
        {!hasProfile ? (
          <div className="profile-setup">
            <div className="character-picker" role="group" aria-label={t.charactersAria}>
              {characterProfiles.map((char) => (
                <button
                  key={char.id}
                  type="button"
                  className="character-circle"
                  data-selected={selectedChar === char.id || undefined}
                  aria-label={`${t.characterLabel} ${char.index}`}
                  aria-pressed={selectedChar === char.id}
                  onClick={() => setSelectedChar(char.id)}
                >
                  <Image
                    className="character-avatar-img"
                    src={char.image}
                    alt=""
                    width={108}
                    height={108}
                    unoptimized
                    style={{ objectPosition: char.position }}
                  />
                </button>
              ))}
            </div>
            {!selectedChar ? (
              <strong className="setup-title">{t.selectCharacter}</strong>
            ) : (
              <form className="profile-form" onSubmit={saveProfile}>
                <input
                  className="profile-name-input"
                  aria-label={t.usernameAria}
                  placeholder={t.usernamePlaceholder}
                  autoFocus
                  maxLength={24}
                  value={usernameDraft}
                  onChange={(e) => setUsernameDraft(e.target.value)}
                  required
                />
                <button
                  type="submit"
                  className="profile-save-button"
                  disabled={!usernameDraft.trim()}
                >
                  {t.saveProfile}
                </button>
              </form>
            )}
          </div>
        ) : !rows.length ? (
          <div className="empty">
            <Image className="chat-mixtape" src="/art/chat-mixtape.webp" alt="" width={108} height={74} unoptimized />
            <strong>
              {tab === "chat" ? t.emptyChat : t.emptyRequests}
            </strong>
          </div>
        ) : (
          rows.map((m) => (
            <article className="message" key={m.id}>
              <span
                className="avatar"
                aria-hidden="true"
                style={
                  m.alias === channel.alias
                    ? undefined
                    : ({
                        "--tint": String(
                          ([...m.alias].reduce(
                            (n, c) => n + c.charCodeAt(0),
                            0,
                          ) %
                            100) +
                            265,
                        ),
                      } as React.CSSProperties)
                }
              >
                {m.alias === channel.alias ? (
                  <Image
                    className="character-avatar-img"
                    src={activeChar.image}
                    alt=""
                    width={52}
                    height={52}
                    unoptimized
                    style={{ objectPosition: activeChar.position }}
                  />
                ) : (
                  m.alias.slice(0, 1).toUpperCase()
                )}
              </span>
              <div className="message-bubble">
                <div className="author">
                  <b>{m.alias}</b>
                  <time dateTime={new Date(m.sent).toISOString()}>
                    {new Date(m.sent).toLocaleTimeString(lang === "en" ? "en-US" : "es", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
                {m.kind === "request" ? (
                  <p className="requested">
                    <Music2 size={14} />
                    {m.body} · {m.artist}
                  </p>
                ) : reactionByPayload.has(m.body) ? (
                  <p className="reaction-burst-row" role="img" aria-label={m.body}>
                    <ReactionSprites
                      id={reactionByPayload.get(m.body)!}
                      size={22}
                    />
                  </p>
                ) : (
                  <p>{m.body}</p>
                )}
              </div>
            </article>
          ))
        )}
      </div>
      <div className="composer">
        {displayError && (
          <p className="composer-notice" role="alert">
            {displayError}
          </p>
        )}
        {hasProfile && tab === "chat" && (
          <div className="quick-reactions" role="group" aria-label={t.quickReactionsAria}>
            {quickReactions.map((reaction) => (
              <button
                key={reaction.id}
                type="button"
                className="quick-reaction-btn"
                aria-label={t.reactionLabels[reaction.id]}
                disabled={!channel.online || sending}
                onClick={() => void postMessage("chat", reaction.payload, "")}
              >
                <ReactionSprites id={reaction.id} size={18} />
              </button>
            ))}
          </div>
        )}
        <form onSubmit={send}>
          {tab === "request" && (
            <input
              className="artist-input"
              placeholder={t.artistPlaceholder}
              aria-label={t.artistPlaceholder}
              value={artist}
              maxLength={100}
              disabled={!hasProfile}
              onChange={(e) => setArtist(e.target.value)}
              required
            />
          )}
          <div className="compose-line">
            <input
              ref={field}
              aria-label={tab === "chat" ? t.messageAria : t.songTitleAria}
              placeholder={
                !hasProfile
                  ? t.needProfilePlaceholder
                  : tab === "chat"
                    ? t.writeMessagePlaceholder
                    : t.songTitleAria
              }
              value={tab === "chat" ? message : song}
              maxLength={tab === "chat" ? 360 : 100}
              disabled={!hasProfile}
              onChange={(e) =>
                tab === "chat"
                  ? setMessage(e.target.value)
                  : setSong(e.target.value)
              }
              required
            />
            <button
              className="send-button"
              aria-label={tab === "chat" ? t.sendMessageAria : t.sendRequestAria}
              disabled={!canSend}
            >
              <svg width="17" height="17" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                <g clipPath="url(#send-plane-clip)">
                  <path
                    d="M27.5625 0.171875C27.9063 0.421875 28.0469 0.755208 27.9844 1.17188L23.9844 25.1719C23.9323 25.474 23.7657 25.7083 23.4844 25.875C23.3386 25.9583 23.1771 26 23 26C22.8854 26 22.7604 25.974 22.625 25.9219L15.5469 23.0312L11.7657 27.6406C11.5782 27.8802 11.3229 28 11 28C10.8646 28 10.75 27.9792 10.6563 27.9375C10.4584 27.8646 10.2995 27.7422 10.1797 27.5703C10.0599 27.3984 10 27.2083 10 27V21.5469L23.5 5L6.7969 19.4531L0.625027 16.9219C0.23961 16.776 0.0312771 16.4896 2.71267e-05 16.0625C-0.0208062 15.6458 0.14586 15.3385 0.500027 15.1406L26.5 0.140625C26.6563 0.046875 26.8229 0 27 0C27.2084 0 27.3959 0.0572917 27.5625 0.171875Z"
                    fill="currentColor"
                  />
                </g>
                <defs>
                  <clipPath id="send-plane-clip">
                    <rect width="28" height="28" fill="white" />
                  </clipPath>
                </defs>
              </svg>
            </button>
          </div>
        </form>
        {tab === "request" && (
          <div
            className="payment-methods"
            role="group"
            aria-label={t.paymentMethodsAria}
          >
            {paymentMethods.map((method) =>
              method.href ? (
                <a
                  key={method.id}
                  className={`payment-tile payment-${method.id}`}
                  href={method.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={method.label}
                  title={method.label}
                >
                  <PaymentLogo id={method.id} />
                </a>
              ) : (
                <button
                  key={method.id}
                  type="button"
                  className={`payment-tile payment-${method.id}`}
                  aria-label={method.label}
                  title={method.label}
                >
                  <PaymentLogo id={method.id} />
                </button>
              ),
            )}
          </div>
        )}
      </div>
      </div>
    </section>
  );
}
