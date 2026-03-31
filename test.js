var moveZeroes = function(nums) {
    const size = nums.length;
    let j = 0;
    for(let i = 0; i < size; i ++) {
        if(nums[i] == 0) {
            continue;
        } else {
            let temp = nums[i];
            nums[i] = nums[j];
            nums[j] = temp;
            j++;
            console.log(nums)
        }
        return nums;
    }
};


moveZeroes([0,1,0,3,12]);