<template>
  <HomePage />
</template>

<script setup lang="ts">
import HomePage from './views/HomePage.vue';
</script>

<style>
body, html, #app {
  margin: 0;
  padding: 0;
  height: 100%;
  overflow: hidden;
}

.hud-bar {
  position: relative;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  background: #172334;
  color: #f8fafc;
}

.team-dot {
  display: inline-block;
  flex-shrink: 0;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
</style>