#!/bin/bash

CONTAINER_ID=''

while getopts i: flag
do
    case "${flag}" in
        i) CONTAINER_ID=${OPTARG};;
    esac
done

echo 'Started coping from '$CONTAINER_ID

sudo rm -rf ./dist
sudo docker cp $CONTAINER_ID:/vue/dist ./vue/dist

sudo rm -rf ./node_modules
sudo docker cp $CONTAINER_ID:/vue/node_modules ./vue/node_modules

sudo rm -rf ./package-lock.json
sudo docker cp $CONTAINER_ID:/vue/package-lock.json ./vue/package-lock.json

echo 'Success copied from '$CONTAINER_ID
