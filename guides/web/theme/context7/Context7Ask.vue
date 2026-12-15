<script setup lang="ts">
import { CONTEXT7_SEARCH_TEXT } from './context7'
</script>

<template>
  <blockquote
    data-context7-ask="true"
    aria-hidden="true"
    style="
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    "
  >
    <h2>Search</h2>
    <p>{{ CONTEXT7_SEARCH_TEXT }}</p>
  </blockquote>
</template>